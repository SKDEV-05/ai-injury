# RAPPORT TECHNIQUE & DOSSIER DE PRÉSENTATION — AI4FC’26
## PROJET : ATHLETE SHIELD (DR. SAFETY)
### Système Intelligent de Détection Préventive des Risques de Blessures Sportives par Vision Artificielle

* **Compétition :** AI4Football Innovation Day — International AI4Football Competition 2026 (**AI4FC’26**)
* **Lieu & Date :** FSAC – Université Hassan II de Casablanca (UH2C) • 15 Décembre 2026
* **Track de Compétition :** **Track 01 — Computer Vision** (*Detection, tracking, video analysis*)
* **Équipe :** Team Athlete Shield (Dr. Safety) — Maroc

---

## TABLE DES MATIÈRES
1. [Résumé Exécutif (Executive Summary)](#1-résumé-exécutif)
2. [Contexte, Problématique & Objectifs](#2-contexte-problématique--objectifs)
3. [Positionnement Stratégique & Correspondance avec le Barème AI4FC’26](#3-positionnement-stratégique--correspondance-avec-le-barème-ai4fc26)
4. [Architecture Technique Globale du Système](#4-architecture-technique-globale-du-système)
5. [Méthodologie IA & Modélisation Biomécanique](#5-méthodologie-ia--modélisation-biomécanique)
6. [Données Réelles & Ancrage Football Marocain (Botola Pro)](#6-données-réelles--ancrage-football-marocain-botola-pro)
7. [Interface Clinique, Streaming Temps Réel & Rapports PDF](#7-interface-clinique-streaming-temps-réel--rapports-pdf)
8. [Protocole Expérimental, Résultats & Limites Scientifiques](#8-protocole-expérimental-résultats--limites-scientifiques)
9. [Éthique, Confidentialité & Garde-Fous Médicaux](#9-éthique-confidentialité--garde-fous-médicaux)
10. [Guide Pratique : Passage sur le Poster A3 & Soutenance Orale (Pitch 10 min)](#10-guide-pratique--passage-sur-le-poster-a3--soutenance-orale)

---

## 1. RÉSUMÉ EXÉCUTIF

Dans le football professionnel et particulièrement au sein des championnats exigeants comme la **Botola Pro Inwi**, les blessures ligamentaires et musculaires (rupture du ligament croisé antérieur — LCA, lésions des ischio-jambiers, entorses graves) représentent un coût humain, sportif et financier majeur. Aujourd'hui, la médecine sportive reste majoritairement **réactive** : le staff médical intervient *après* la chute ou l'arrêt du joueur.

**Athlete Shield (Dr. Safety)** propose une solution logicielle **non invasive, sans capteurs portables (zero-wearable) et 100 % opérationnelle hors ligne**, capable d'analyser un flux vidéo (caméra en bord de terrain, vidéo MP4 ou diffusion TV) à l'aide de la vision par ordinateur (`MediaPipe PoseLandmarker`) pour :
1. Extraire **33 repères squelettiques 3D** en temps réel et mesurer les angles articulaires clés (genoux, chevilles, épaules, hanches).
2. Détecter des anomalies cinématiques précurseurs (affaissement du genou, asymétrie de foulée/boiterie, décélération brutale, chute, protection de l'épaule) filtrées par lissage temporel **EMA** et **persistance multi-frames**.
3. Fusionner ces signaux avec le **dossier médical historique du joueur** pour produire un **score de risque explicable ($0\text{ à }100\%$)**.
4. Diffuser le flux annoté en **MJPEG sans écriture disque** vers un cockpit web (`Next.js`), capturer automatiquement l'arrêt sur image critique (*freeze-frame*), et générer un **rapport médical PDF clinique signé par le médecin du club**.

---

## 2. CONTEXTE, PROBLÉMATIQUE & OBJECTIFS

### 2.1 Constat Terrain
* **Médecine réactive :** Un joueur présentant une instabilité du genou ou une asymétrie de course continue souvent de jouer jusqu'à la rupture complète du LCA (6 à 9 mois d'indisponibilité).
* **Barrière financière des wearables :** Les gilets GPS/IMU et laboratoires biomécaniques 3D à marqueurs sont coûteux, contraignants à calibrer et souvent inaccessibles aux clubs formateurs et académies marocaines.
* **Bruit des modèles bruts :** Les détecteurs de pose génériques produisent des coordonnées instables d'une image à l'autre et ignorent totalement les antécédents chirurgicaux de l'athlète.

### 2.2 Objectifs du Projet
| Code | Objectif | Réponse Technique Apportée |
| :--- | :--- | :--- |
| **O1** | **Analyse cinématique sans capteur** | Estimation de pose 33 points via `MediaPipe` sur flux vidéo monoculaire standard (MP4 ou caméra USB). |
| **O2** | **Stabilité & Réduction des faux positifs** | Filtrage exponentiel (EMA $\alpha = 0{,}45$), seuil de visibilité ($\ge 0{,}50$) et validation par persistance ($2\text{ à }6$ frames consécutives). |
| **O3** | **Explicabilité & Fusion historique** | Chaque point du score de risque est justifié (`risk_breakdown`) et croisé avec les antécédents médicaux (Botola Pro & Kaggle). |
| **O4** | **Décision clinique rapide sur le terrain** | Cockpit temps réel (WebSockets + MJPEG), alerte sonore/visuelle, capture *freeze-frame* et génération instantanée de PDF signé. |

---

## 3. POSITIONNEMENT STRATÉGIQUE & BARÈME AI4FC’26

Ce rapport est conçu pour maximiser les points sur les **deux phases d'évaluation** du règlement officiel AI4FC’26 :

| Phase | Critère du Jury | Poids | Points Forts d'Athlete Shield à Mettre en Avant |
| :--- | :--- | :---: | :--- |
| **Stand (60 pts)** | **Relevance** | 10 pts | Répond à un besoin critique du football marocain (Botola Pro : cas réels Hafidi & Benhalib). |
| | **Innovation** | 10 pts | Fusion temps réel *Computer Vision + Historique médical + Explicabilité + PDF clinique automatique*. |
| | **Technical & AI quality** | **15 pts** | Lissage EMA, vitesse calibrée par taille apparente ($\text{m/s}$), persistance multi-frames, benchmark quantifié (`-45%` latence, `-72,5%` flicker). |
| | **Prototype maturity** | **15 pts** | Application complète *end-to-end* (FastAPI + SQLite + Next.js + PDF), tests automatisés (`7/7` pytest, `0` erreur TS) et mode 100 % offline. |
| | **Impact on football** | 5 pts | Déployable sur un simple PC portable et une caméra, accessible à tout club ou académie. |
| | **Ethics and data** | 5 pts | Approche *Human-in-the-Loop* (aide au diagnostic uniquement) et stockage local SQLite confidentiel. |
| **Pitch (40 pts)** | **Presentation clarity** | 10 pts | Trame stricte en 6 slides (`AI4FC26_Pitch_AthleteShield.pptx`), message clair dès la 1ère minute. |
| | **Demonstration quality** | 10 pts | Scénario offline répétable en 2 minutes sur le cas réel d'Abdelilah Hafidi jusqu'au PDF signé. |
| | **Scientific & tech expertise** | 10 pts | Formules géométriques exactes, choix d'architecture justifiés et limites scientifiques assumées. |
| | **Feasibility & prospects** | 5 pts | Coût d'adoption nul en matériel, feuille de route claire (`YOLOv8 + ByteTrack`, GPU). |
| | **Answers to the jury** | 5 pts | Réponses préparées sur la calibration de vitesse, l'occultation, les 22 joueurs et l'éthique médicale. |

---

## 4. ARCHITECTURE TECHNIQUE GLOBALE DU SYSTÈME

L'architecture repose sur un traitement **en mémoire vive (Zero-Disk Streaming)** afin d'éliminer les goulots d'étranglement disque et garantir une réactivité temps réel :

```text
+-------------------------------------------------------------------+
| 1. SOURCES VIDÉO & DONNÉES                                        |
|    • Vidéos locales MP4 (Mode Stand 100% Offline)                 |
|    • Caméra live / Vidéo uploadée / Flux YouTube                  |
|    • Base Athlètes Botola Pro & Historique (CSV + SQLite)         |
+---------------------------------+---------------------------------+
                                  |
                                  v
+-------------------------------------------------------------------+
| 2. MOTEUR DE VISION & ANALYSE (video_worker.py + risk_engine.py)  |
|    • Redimensionnement inférence : 384 px (HUD affiché en 640 px) |
|    • MediaPipe PoseLandmarker (33 repères squelettiques 3D)       |
|    • Lissage EMA (α=0.45) + Gating visibilité (≥0.50)             |
|    • Calculs cinématiques, persistance (2–6 frames) & Risk Fusion |
+----------------+--------------------------------+-----------------+
                 |                                |
   Flux MJPEG    |                                | Télémétrie JSON
   (/stream/live)|                                | (WebSocket /live)
                 v                                v
+-------------------------------------------------------------------+
| 3. BACKEND FASTAPI & PERSISTANCE (main.py + database.py)          |
|    • Gestion asynchrone du worker vidéo et freeze-frame critique  |
|    • Persistance SQLite (safety.db) : alertes, rapports, joueurs  |
|    • Générateur de graphiques (Matplotlib) & Bilans PDF (FPDF2)   |
+---------------------------------+---------------------------------+
                                  |
                                  v
+-------------------------------------------------------------------+
| 4. COCKPIT MÉDICAL NEXT.JS (frontend/src)                        |
|    • Sélecteur de scénarios offline & catalogue Botola Pro        |
|    • Flux vidéo MJPEG live + Badges FPS / Latence (ms)            |
|    • Explicabilité IA en direct + Squelette SVG interactif        |
|    • Signature clinique du médecin & Téléchargement PDF           |
+-------------------------------------------------------------------+
```

### Fichiers Clés du Projet
* `backend/risk_engine.py` : Moteur cinématique pur (`InjuryRiskEngine`, `EngineConfig`, `calculate_angle`).
* `backend/video_worker.py` : Worker vidéo asynchrone (`VideoAnalysisWorker`), buffer JPEG en mémoire, overlay HUD.
* `backend/database.py` : Couche de persistance `SQLite` (`safety.db`) pour les alertes, rapports signés et fiches personnalisées.
* `backend/main.py` : API REST & WebSocket FastAPI, flux MJPEG `/stream/live`, endpoints `/presets`, `/players/catalog`, `/benchmark`, et génération PDF.
* `backend/benchmark.py` : Script reproductible d'évaluation quantitative sur les clips vidéo locaux.
* `backend/tests/` : Suite de tests unitaires et d'intégration (`pytest`).
* `frontend/src/` : Interface Next.js 16 / React 19 (`DashboardView.tsx`, `PlayerDetailView.tsx`, `LoginView.tsx`, `websocket.ts`).

---

## 5. MÉTHODOLOGIE IA & MODÉLISATION BIOMÉCANIQUE

### 5.1 Extraction & Lissage Temporel Anti-Jitter
À chaque frame, `MediaPipe PoseLandmarker` extrait 33 points anatomiques normalisés $(x, y, z, \text{visibility})$. Pour éviter les tremblements (*jitter*) provoquant de fausses alertes :
1. **Lissage EMA (Exponential Moving Average) :**
   $$\hat{p}_t = \alpha \cdot p_t + (1 - \alpha) \cdot \hat{p}_{t-1}, \quad \text{avec } \alpha = 0{,}45$$
   Si la visibilité d'un repère chute sous $0{,}50$, $\alpha$ est réduit à $0{,}15$ pour privilégier l'état lissé précédent.
2. **Persistance Multi-Frames :** Une anomalie n'est validée que si elle persiste sur $k$ images consécutives ($k=2$ pour chute, $k=3$ pour arrêt brutal, $k=4$ pour instabilité du genou, $k=5$ pour inclinaison d'épaule, $k=6$ pour boiterie).

### 5.2 Calibration de la Vitesse Sans GPS
La vitesse instantanée de déplacement du centroïde du bassin est convertie en $\text{m/s}$ grâce à la taille apparente du joueur dans l'image :
* La distance verticale moyenne épaule–cheville représente environ $82\%$ de la stature humaine standard ($1{,}78\text{ m}$).
* Cela permet d'obtenir une vitesse normalisée calibrée ($\text{m/s}$ et $\text{km/h}$) sans capteurs externes ni valeurs simulées aléatoirement.

### 5.3 Règles Biomécaniques & Calcul des Angles
Pour trois articulations $a$ (hanche), $b$ (genou) et $c$ (cheville), l'angle articulaire $\theta$ vaut :
$$\theta = \arccos\left(\frac{\overrightarrow{ba} \cdot \overrightarrow{bc}}{\max(\|\overrightarrow{ba}\|\|\overrightarrow{bc}\|, 10^{-9})}\right)$$

| Indicateur Détecté | Mécanisme & Seuil d'Alerte | Poids de Base | Pathologie Associée |
| :--- | :--- | :---: | :--- |
| **Chute / Effondrement (`fall_detected`)** | Chute verticale rapide du bassin ($\Delta y_{\text{hip}} > 0{,}22$) proche du niveau des chevilles | $+0{,}50$ | Traumatisme sévère / Commotion |
| **Boiterie (`limp_detected`)** | Indice d'asymétrie entre vitesse max cheville gauche vs droite $> 55\%$ sur fenêtre glissante | $+0{,}35$ | Entorse cheville / Douleur musculaire |
| **Décélération brutale (`sudden_stop`)** | Chute de vitesse de $> 2{,}6\text{ m/s}$ à $< 0{,}5\text{ m/s}$ en quelques frames | $+0{,}25$ | Claquage ischio-jambiers / Freinage |
| **Instabilité genou (`unstable_knee`)** | Angle genou $< 75^\circ$ (critique) ou $< 100^\circ$ avec déséquilibre corporel $> 0{,}14$ | $+0{,}25$ | Rupture / Entorse du LCA |
| **Protection épaule (`shoulder_*`)** | Inclinaison épaules $> 0{,}068$ ou poignet maintenu en garde contre le thorax | $+0{,}20$ | Luxation / Choc acromio-claviculaire |
| **Déséquilibre répété / Fatigue** | $> 5$ frames de déséquilibre postural ou chute de vitesse $> 45\%$ | $+0{,}25 / +0{,}15$ | Surcharge neuromusculaire |

### 5.4 Fusion Historique & Explicabilité IA
Si une anomalie active correspond à un antécédent médical enregistré pour l'athlète :
* Antécédent de rupture LCA : **$+0{,}35$** | Chirurgie du LCA : **$+0{,}45$**
* Instabilité du genou / Ménisque : **$+0{,}30$** | Chirurgie du genou : **$+0{,}40$**
* Lésion musculaire (cuisse / ischios) : **$+0{,}30$** | Blessure / Chirurgie épaule : **$+0{,}30 / +0{,}40$**
* Profil à récidives multiples : **$+0{,}20$**

Le score final est borné dans $[0{,}0 ; 1{,}0]$ et classifié en 4 niveaux : **SAFE** ($<0{,}40$), **WARNING** ($0{,}40–0{,}69$), **HIGH RISK** ($0{,}70–0{,}89$) et **CRITICAL** ($\ge 0{,}90$), accompagné d'une liste explicite `risk_breakdown` affichée dans l'interface.

---

## 6. DONNÉES RÉELLES & ANCRAGE FOOTBALL MAROCAIN (BOTOLA PRO)

Le fichier `backend/kaggle_football_injuries.csv` et la table SQLite `custom_players` regroupent **32 profils de joueurs** incluant :
* **Clubs de Botola Pro Inwi & Sélection Marocaine (16 profils) :**
  * **Raja Club Athletic :** Abdelilah Hafidi (#18), Mahmoud Benhalib (#10), Anas Zniti (#1), Yousri Bouzok (#7)
  * **Wydad Athletic Club :** Yahya Jabrane (#5), Ayoub El Amloud (#22), Jamal Harkass (#4)
  * **AS FAR Rabat :** Mohamed Hrimat (#34), Amine Zouhzouh (#10)
  * **RS Berkane :** Issoufou Dayo (#4), Youssef Mehri (#11)
  * **Équipe Nationale Maroc (Lions de l'Atlas) :** Achraf Dari (#20), Nayef Aguerd (#5), Azzedine Ounahi (#8), Sofyan Amrabat (#4), Noussair Mazraoui (#3)
* **Joueurs Internationaux de référence (16 profils) :** Mohamed Salah, Lionel Messi, Cristiano Ronaldo, Neymar Jr, Kevin De Bruyne, Virgil van Dijk, Sergio Ramos, etc.
* **5 Clips Vidéo Locaux Offline (`/presets`) :** `hafidi_injury.mp4`, `benhalib_injury.mp4`, `salah_injury.mp4`, `neymar_jr.mp4`, et `run_test.mp4` (course saine de contrôle).

---

## 7. INTERFACE CLINIQUE, STREAMING TEMPS RÉEL & RAPPORTS PDF

1. **Streaming MJPEG Zero-Disk (`/stream/live`) :** Remplace l'ancien mécanisme d'écriture disque (`live_stream.jpg`) et de rafraîchissement par polling HTTP par un flux continu encodé en RAM, éliminant les conflits d'accès fichiers sous Windows et le scintillement visuel.
2. **Cockpit Dashboard (`DashboardView.tsx`) :**
   * Mode 100 % Offline avec sélecteur de scénarios réels, import vidéo MP4, caméra live, boucle continue pour démonstration sur stand et mode simulation.
   * Alertes visuelles et sonores dynamiques avec sirène médicale désactivable.
   * Cartes d'explicabilité IA affichant en direct les pourcentages attribués à chaque facteur.
3. **Fiche Joueur & Rapport PDF (`PlayerDetailView.tsx` & `main.py`) :**
   * Schéma squelette anatomique SVG coloré dynamiquement selon l'état des articulations.
   * Estimation de durée de récupération, dates prévisionnelles de retour à l'entraînement et en match, charge de travail progressive et recommandations nutritionnelles.
   * Graphique temporel d'évolution du risque (`Matplotlib`) + capture *freeze-frame* intégrés dans un **rapport PDF officiel (`FPDF2`)** archivé dans SQLite (`safety.db`).

---

## 8. PROTOCOLE EXPÉRIMENTAL, RÉSULTATS & LIMITES SCIENTIFIQUES

### 8.1 Vérification Logicielle Automatisée
* **Suite de tests Backend (`pytest -v tests/`) :** **7 / 7 tests réussis** (géométrie des angles, détection chute, détection affaissement genou avec persistance, profil sain, endpoints `/players/catalog`, `/presets`, cycle `/start-analysis` → `/stop-analysis`).
* **Vérification TypeScript Frontend (`npx tsc --noEmit`) :** **0 erreur**.

### 8.2 Benchmark Quantitatif sur Vidéos Réelles (`benchmark.py`)
Exécuté sur **5 scénarios vidéo réels** (`180` frames/clip sur CPU) comparant notre pipeline optimisé (**384 px + Lissage EMA + Persistance**) à la référence brute (**640 px sans lissage ni persistance**) :

| Métrique Globale | Notre Pipeline (Ours) | Référence Brute (Baseline) | Gain Mesuré ($\Delta$) |
| :--- | :---: | :---: | :---: |
| **Latence moyenne d'inférence** | **216,5 ms / frame** | 393,9 ms / frame | **-45,0 %** |
| **Débit CPU (FPS moyen / pic)** | **4,6 FPS (pic 8,2 FPS)** | 2,5 FPS (pic 6,5 FPS) | **+84,0 % FPS moyen** |
| **Instabilité d'alerte (flickers sur 5 clips)** | **41 transitions** | 149 transitions | **-72,5 % de clignotement** |

#### Résultats Détaillés par Scénario :
| Scénario Vidéo | Club / Contexte | Couverture Pose | Risque Max (Ours) | Anomalies Détectées | Flickers (Base → Ours) |
| :--- | :--- | :---: | :---: | :--- | :---: |
| **Abdelilah Hafidi** (`hafidi_injury.mp4`) | Raja CA (LCA) | `77,8 %` | **1,00 (`CRITICAL`)** | Genou instable ($7{,}4^\circ$ min), Épaule | `44 → 12` (`-72,7%`) |
| **Mahmoud Benhalib** (`benhalib_injury.mp4`) | Raja CA (Genou) | `80,0 %` | **0,70 (`HIGH RISK`)** | Arrêt brutal, Chute, Épaule | `26 → 8` (`-69,2%`) |
| **Mohamed Salah** (`salah_injury.mp4`) | Liverpool (Épaule) | `91,7 %` | **1,00 (`CRITICAL`)** | Protection & inclinaison épaule | `44 → 12` (`-72,7%`) |
| **Neymar Jr** (`neymar_jr.mp4`, 180 fr.) | Santos / Broadcast | `0,6 %` | `0,00` | *Plan large / occultation intro* | `0 → 0` |
| **Contrôle Course** (`run_test.mp4`) | Course saine | `98,3 %` | `1,00` *(Faux positif)* | Flexion sprint 2D de profil ($14{,}8^\circ$) | `35 → 9` (`-74,3%`) |

### 8.3 Limites Scientifiques Identifiées (Transparence Jury)
1. **Occultation sur plans larges TV :** Lorsque la caméra filme le terrain entier de très loin ou que plusieurs joueurs se chevauchent (`neymar_jr.mp4` début de séquence), MediaPipe seul perd la détection (`0,6 %` sur les 180 premières frames). *Solution future : pré-détection et tracking multi-joueurs via `YOLOv8 + ByteTrack`.*
2. **Projection 2D du sprint de profil :** Sur un coureur sain filmé de côté (`run_test.mp4`), la flexion naturelle du genou en phase de balancement arrière paraît aiguë en projection 2D (`14,8°`) et génère un faux positif. *Solution future : classifieur de phase de foulée (appui vs oscillation) et calcul d'angle 3D.*
3. **Débit CPU vs Temps Réel 30 FPS :** Sur CPU seul (`216,5 ms/frame`), la cadence est de `4,6–8,2 FPS`. Le passage sur GPU (CUDA / TensorRT / ONNX Runtime) permet d'atteindre `30+ FPS` en production.

---

## 9. ÉTHIQUE, CONFIDENTIALITÉ & GARDE-FOUS MÉDICAUX

* **Principe *Human-in-the-Loop* :** L'IA est strictement un **assistant de triage et d'alerte précoce**. Elle ne pose jamais de diagnostic médical autonome : seul le médecin du club examine, commente et signe officiellement le rapport clinique.
* **Confidentialité des Données Médicales :** Les historiques de blessures et rapports PDF sont stockés localement dans `SQLite` (`safety.db`) au sein du club, sans aucun envoi vers un cloud public tiers.
* **Transparence Algorithmique :** Aucun score « boîte noire » — chaque alerte affiche le détail chiffré (`risk_breakdown`) expliquant la part liée à la biomécanique en direct et celle liée aux antécédents médicaux.

---

## 10. GUIDE PRATIQUE : POSTER A3 & SOUTENANCE ORALE (PITCH)

### 10.1 Vos Supports Déjà Générés dans le Dossier Projet
| Support | Fichier | Usage le Jour J |
| :--- | :--- | :--- |
| **Poster A3 Officiel (Track 01)** | `AI4FC26_Poster_A3_AthleteShield.pptx` | À relire (compléter noms, université, email, QR Code) puis imprimer en format A3 pour le stand (10:00–12:30). |
| **Deck Pitch Final (6 Slides)** | `AI4FC26_Pitch_AthleteShield.pptx` | Présentation finale conforme à la Page 12 du guide (*5 min Présentation + 2 min Démo + 3 min Q&A*). |
| **Fiches Pitch & Q&A Jury** | `COMPETITION_KIT_AI4FC26.md` | Script mot-à-mot de la démo de 2 minutes et réponses aux 8 questions pièges du jury. |
| **Lanceur Démo Stand Offline** | `start_demo.ps1` | Lance en 1 clic le serveur Backend (`:8050`) et le Frontend (`:3000`) sans besoin d'Internet. |

### 10.2 Répartition Idéale du Pitch de 5 Minutes (6 Slides)
1. **Slide 1 — Team & Project (0:30) :** Accroche claire (*« Détecter les risques de rupture avant la blessure, sans aucun capteur sur le joueur »*) + présentation de l'équipe et du Track 01.
2. **Slide 2 — Football Challenge (0:45) :** Coût d'une rupture du LCA en Botola Pro (6–9 mois), limites de la médecine réactive et coût des wearables.
3. **Slide 3 — Solution & Innovation (0:50) :** Les 4 piliers différenciants (33 repères sans capteur, fusion Botola Pro, explicabilité IA, PDF signé).
4. **Slide 4 — Architecture & AI (1:05) :** Pipeline `384px` + EMA ($\alpha = 0{,}45$) + Persistance + MJPEG Zero-Disk (`-45%` latence, `-72,5%` flicker).
5. **Slide 5 — Demo & Results (1:05) :** Tableau comparatif chiffré + cas réel **Abdelilah Hafidi** (`1.00 CRITICAL`) & **Mahmoud Benhalib** (`0.70 HIGH RISK`) + transparence sur les 2 limites observées.
6. **Slide 6 — Impact & Outlook (0:45) :** Accessibilité pour les clubs marocains, garde-fous éthiques (*Doctor-in-the-Loop*), et roadmap (`YOLOv8 + ByteTrack`, phase de foulée, GPU 30 FPS).

### 10.3 Checklist Finale J-1 (14 Décembre 2026)
- [ ] Vérifier les noms d'auteurs, affiliation et QR code sur `AI4FC26_Poster_A3_AthleteShield.pptx` et exporter en PDF pour impression A3.
- [ ] Exporter `AI4FC26_Pitch_AthleteShield.pptx` en `.pdf` (copie de secours exigée par la Page 13 du guide).
- [ ] Enregistrer une vidéo backup locale de 2 minutes montrant la démo complète sur `localhost:3000` (Plan B exigé par la Page 8 & 13).
- [ ] Tester `start_demo.ps1` avec le Wi-Fi désactivé pour valider le fonctionnement 100 % offline.
- [ ] Chronométrer la répétition : **5 min slides + 2 min démo live**.
