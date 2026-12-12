"""
Historical Player Search & Biomechanical/Medical Cohort Similarity Engine
Computes weighted Jaccard/Cosine similarity across athletes' prior injuries,
surgeries, positional demands, and active detected biomechanical body regions.
"""

from __future__ import annotations

from typing import Any, Dict, List, Set

FRENCH_SEARCH_ALIASES: Dict[str, List[str]] = {
    "lca": ["acl_tear", "acl_surgery"],
    "genou": ["acl_tear", "knee_instability", "meniscus_tear", "knee_surgery", "acl_surgery"],
    "menisque": ["meniscus_tear", "meniscus_surgery"],
    "ménisque": ["meniscus_tear", "meniscus_surgery"],
    "epaule": ["shoulder_dislocation", "shoulder_instability", "shoulder_surgery"],
    "épaule": ["shoulder_dislocation", "shoulder_instability", "shoulder_surgery"],
    "cheville": ["ankle_sprain", "ankle_fracture", "ankle_surgery"],
    "ischio": ["hamstring_strain", "hamstring_tear", "hamstring_surgery"],
    "cuisse": ["thigh_muscle_strain", "thigh_muscle_rupture"],
    "mollet": ["calf_strain"],
}

REGION_INJURY_MAP: Dict[str, Set[str]] = {
    "knee": {"acl_tear", "knee_instability", "meniscus_tear", "acl_surgery", "knee_surgery", "meniscus_surgery"},
    "lower_limb/gait": {"hamstring_strain", "hamstring_tear", "thigh_muscle_strain", "calf_strain", "ankle_sprain", "limping"},
    "shoulder/upper_body": {"shoulder_dislocation", "shoulder_instability", "shoulder_surgery"},
    "full_body/fall": {"acl_tear", "shoulder_dislocation", "back_strain", "ankle_sprain"},
}


def _position_group(pos: str) -> str:
    p = (pos or "").lower()
    if any(k in p for k in ("gardien", "keeper", "gk")):
        return "goalkeeper"
    if any(k in p for k in ("défens", "defens", "arrière", "arriere", "latéral", "lateral", "back")):
        return "defender"
    if any(k in p for k in ("milieu", "midfield")):
        return "midfielder"
    return "forward"


def _jaccard(a: Set[str], b: Set[str]) -> float:
    if not a and not b:
        return 0.0
    union = a | b
    if not union:
        return 0.0
    return len(a & b) / len(union)


def search_players(catalog: Dict[str, Dict[str, Any]], query: str = "", limit: int = 12) -> List[Dict[str, Any]]:
    """Searches historical player catalog by name, club, position, or French/English injury term."""
    q = (query or "").strip().lower()
    all_players = list(catalog.values())
    if not q:
        return all_players[:limit]

    alias_tags: Set[str] = set()
    for term, tags in FRENCH_SEARCH_ALIASES.items():
        if term in q:
            alias_tags.update(tags)

    scored = []
    for prof in all_players:
        name = str(prof.get("name", "")).lower()
        club = str(prof.get("club", "")).lower()
        pos = str(prof.get("position", "")).lower()
        injuries = [str(x).lower() for x in prof.get("previous_injuries", [])]
        surgeries = [str(x).lower() for x in prof.get("surgeries", [])]
        inj_set = set(injuries) | set(surgeries)

        score = 0
        if q in name:
            score += 10
        if q in club:
            score += 6
        if q in pos:
            score += 4
        if any(q in x for x in inj_set):
            score += 5
        if alias_tags and (alias_tags & inj_set):
            score += 7

        if score > 0:
            scored.append((score, prof))

    scored.sort(key=lambda item: (-item[0], item[1].get("name", "")))
    return [item[1] for item in scored[:limit]]


def find_similar_players(
    target_profile: Dict[str, Any],
    catalog: Dict[str, Dict[str, Any]],
    active_body_region: str = "none",
    top_k: int = 4,
) -> Dict[str, Any]:
    """
    Finds the top-k historically similar players using weighted Jaccard similarity across
    prior injuries, surgeries, positional group, and active biomechanical region.
    """
    target_id = target_profile.get("id", "")
    t_inj = set(target_profile.get("previous_injuries", []))
    t_surg = set(target_profile.get("surgeries", []))
    t_pos_grp = _position_group(target_profile.get("position", ""))
    t_rep = bool(target_profile.get("repeated_injury_history", False))
    region_tags = REGION_INJURY_MAP.get(active_body_region, set())

    # If target has no prior injuries, match against the active detected biomechanical region
    effective_t_inj = t_inj if t_inj else region_tags

    matches: List[Dict[str, Any]] = []
    for pid, cand in catalog.items():
        if pid == target_id:
            continue
        c_inj = set(cand.get("previous_injuries", []))
        c_surg = set(cand.get("surgeries", []))
        c_pos_grp = _position_group(cand.get("position", ""))
        c_rep = bool(cand.get("repeated_injury_history", False))

        inj_sim = _jaccard(effective_t_inj, c_inj)
        surg_sim = _jaccard(t_surg, c_surg) if (t_surg or c_surg) else 0.0
        pos_sim = 1.0 if (t_pos_grp == c_pos_grp) else 0.25
        rep_sim = 1.0 if (t_rep == c_rep) else 0.0
        region_bonus = 0.12 if (region_tags and (region_tags & (c_inj | c_surg))) else 0.0

        total_sim = min(1.0, (0.50 * inj_sim) + (0.25 * surg_sim) + (0.15 * pos_sim) + (0.10 * rep_sim) + region_bonus)
        shared = sorted((effective_t_inj & c_inj) | (t_surg & c_surg))

        if total_sim >= 0.20:
            matches.append({
                "id": pid,
                "name": cand.get("name", pid),
                "club": cand.get("club", "Botola Pro"),
                "position": cand.get("position", "Milieu"),
                "jersey_number": cand.get("jersey_number", 0),
                "similarity_pct": int(round(total_sim * 100)),
                "shared_factors": shared,
                "previous_injuries": list(cand.get("previous_injuries", [])),
                "surgeries": list(cand.get("surgeries", [])),
                "repeated_injury_history": c_rep,
            })

    matches.sort(key=lambda m: (-m["similarity_pct"], -len(m["shared_factors"]), m["name"]))
    top_matches = matches[:top_k]

    cohort_recurrence_pct = (
        int(round((sum(1 for m in top_matches if m["repeated_injury_history"]) / len(top_matches)) * 100))
        if top_matches
        else 0
    )

    return {
        "target_id": target_id,
        "active_body_region": active_body_region,
        "cohort_recurrence_pct": cohort_recurrence_pct,
        "similar_players": top_matches,
    }
