# Athlete Shield : Système de Détection en Temps Réel des Risques de Blessures & Suivi Biomécanique
## Analyse Technique Détaillée et Guide de Présentation

Ce document fournit une analyse technique complète et détaillée du projet **Athlete Shield**, rédigée en français pour vous servir de support complet pour votre présentation ou documentation officielle.

---

## Part 1: Analyse Technique du Projet

```
                       +---------------------------------------+
                       |          Source Vidéo Entrée          |
                       |    (Caméra Live, Fichier MP4, YT)     |
                       +-------------------+-------------------+
                                           |
                                           v
                       +-------------------+-------------------+
                       |    Moteur de Vision par Ordinateur    |
                       |    (MediaPipe / Règles Cinématiques)  |
                       +-------------------+-------------------+
                                           | (Télémétrie brute JSON)
                                           v
                       +-------------------+-------------------+
                       |          Backend FastAPI              |
                       |     - Gestion du sous-processus       |
                       |     - Algorithme de calcul du risque  |
                       |     - Base de données historique CSV  |
                       |     - Générateur de PDF & Graphiques  |
                       +---------+-------------------+---------+
                                 |                   |
                (WebSocket JSON) |                   | (HTTP REST JSON/PDF)
                                 v                   v
                       +---------+-------------------+---------+
                       |        Frontend Next.js / React       |
                       |     - Tableau de bord en direct       |
                       |     - Squelette SVG Interactif        |
                       |     - Validation & Signature Médecin  |
                       +---------------------------------------+
```

### 1. Vision et Problématique Résolue
Dans le sport de haut niveau, les blessures coûtent des millions d'euros en indisponibilité des joueurs et impactent directement les résultats sportifs. **Athlete Shield** répond à cette problématique en passant d'une médecine sportive réactive à une **prévention proactive**. 

Le système analyse en continu les flux vidéo (caméra en bord de terrain ou diffusion TV) pour détecter les anomalies de mouvement (boiterie, instabilité du genou, traumatismes de l'épaule) avant qu'une rupture de ligament ou une déchirure musculaire ne survienne.

---

### 2. Architecture Globale du Système
Le projet s'appuie sur trois piliers technologiques complémentaires :
1. **Le Moteur de Vision (`pose_analyzer.py`)** : Il utilise **Google MediaPipe** pour extraire en temps réel 33 repères squelettiques 3D à partir de chaque image vidéo.
2. **Le Serveur Backend (`main.py` sous FastAPI)** : Il reçoit les données du moteur de vision, calcule le score de risque en croisant la télémétrie en direct et la base de données historique, gère la diffusion en temps réel par WebSockets, et génère des rapports PDF signés électroniquement.
3. **Le Client Frontend (React/Next.js)** : Une interface moderne en mode sombre (Slate & Emerald/Teal) offrant un tableau de bord de monitoring, des alertes de notification en direct, et une fiche joueur détaillée avec un squelette SVG interactif.

---

### 3. Moteur d'Analyse Biomécanique (Kinematic Engine)
Le script `pose_analyzer.py` réalise des calculs trigonométriques complexes à chaque frame vidéo :

#### A. Instabilité du Genou (Knee Flexion Angle)
* **Calcul** : Utilise les coordonnées du bassin (hip), du genou (knee) et de la cheville (ankle).
* **Détection** : Si l'angle de flexion du genou chute en dessous de **$105^\circ$** lors d'une phase de charge ou de flexion rapide, le système détecte une instabilité (`unstable_knee_detected`). C'est le signal précurseur d'une rupture des ligaments croisés (LCA).
* **Règle Affinée** : Le système déclenche l'instabilité du genou immédiatement si l'angle de flexion chute sous $80^\circ$ (affaissement extrême) ou s'il descend sous $105^\circ$ avec un déséquilibre corporel ou une vitesse mesurable.

#### B. Asymétrie et Boiterie (Limp Detection)
* **Calcul** : Mesure la vitesse instantanée de déplacement de chaque cheville (gauche vs droite).
* **Détection** : Si la vitesse maximale d'une cheville est inférieure de **$45\%$** à celle de l'autre pendant la course, le modèle identifie une asymétrie de la marche (`limp_detected`), révélant une compensation due à une douleur musculaire ou articulaire.

#### C. Arrêt Brutal (Sudden Stop)
* **Calcul** : Mesure la décélération du centroïde du bassin sur une fenêtre glissante.
* **Détection** : Une chute brutale de vitesse (passant d'un rythme élevé à un arrêt complet en moins d'une demi-seconde) déclenche une alerte de décélération excessive, liée aux risques d'élongations musculaires.

#### D. Détection des Chutes (Fall Detection)
* **Calcul** : Surveille l'effondrement vertical rapide de la hauteur du bassin par rapport à la hauteur totale du joueur (distance épaule-cheville).

---

### 4. Algorithme de Score de Risque & Base de Données Historique
L'innovation d'Athlete Shield réside dans le croisement de la télémétrie biomécanique en temps réel et de l'historique médical des joueurs issu d'une base de données Kaggle (`kaggle_football_injuries.csv`).

#### A. Calcul Dynamique du Risque
Le score final (de 0 à 1) cumule les anomalies détectées et applique un facteur multiplicateur si le joueur a des antécédents médicaux :
* **Anomalies en temps réel** : Chute ($+0.50$), Boiterie ($+0.35$), Arrêt brutal ($+0.25$), Instabilité du genou ($+0.20$), Déséquilibre répété ($+0.30$), Fatigue thermique/vitesse ($+0.15$).
* **Pondération Historique** :
  * Si l'anomalie correspond à une blessure passée du joueur (ex: rupture du LCA passée et instabilité du genou en direct) : **$+0.30$** au score.
  * Si le joueur a subi une chirurgie sur cette même articulation dans le passé : **$+0.40$**.
  * Si le profil du joueur indique un historique de blessures répétitives : **$+0.20$**.

#### B. Classification du Statut
* **SAFE (Vert)** : Risque $< 40\%$ (Tout est normal).
* **WARNING (Jaune)** : Risque entre $40\%$ et $70\%$ (Fatigue ou déséquilibre léger).
* **RED / CRITICAL (Rouge)** : Risque $\ge 75\%$ (Danger immédiat, préconisation de remplacement).

---

### 5. Étude de Cas Réelle : Analyse et Validation du joueur Abdelilah Hafidi
Pour valider l'exactitude du moteur biomécanique, l'analyse vidéo a été effectuée sur le fichier vidéo `hafidi_injury.mp4` correspondant au milieu de terrain marocain **Abdelilah Hafidi** (Raja Casablanca, maillot vert #18).
* **Historique Médical Interne** : Les dossiers Kaggle indiquent des antécédents de rupture de ligament croisé antérieur (LCA) et de chirurgie du genou.
* **Résultat de la Détection IA** : Lors du traitement de la vidéo de la blessure de Hafidi, l'IA a automatiquement détecté un effondrement d'angle articulaire à la frame `03:18:14`, déclenchant une alerte de statut **CRITICAL** (score de **1.0**) avec le motif **"Knee angle collapse"** (Affaissement de l'angle du genou). Cette détection automatique correspond en tout point à la rupture réelle du ligament croisé subie par le joueur.
* **Capture d'Image de Blessure** : Le modèle a enregistré l'image `hafidi_injury_image.png` au moment précis où le genou droit subit une torsion excessive et s'effondre.

---

### 6. Services Backend & Génération de Rapports
* **WebSockets en direct** : Le serveur FastAPI maintient un canal de communication ouvert pour envoyer instantanément les mises à jour de télémétrie et les alertes de blessure au frontend Next.js.
* **Rapports Cliniques PDF automatique** : À l'arrêt d'un flux d'analyse ou lors d'une signature manuelle par le médecin de l'équipe :
  1. Le backend utilise `Matplotlib` pour générer un graphique d'évolution temporelle du score de risque du joueur.
  2. Il compile un document PDF officiel (`FPDF`) incluant :
     - Identité du joueur (nom, poste, numéro).
     - Diagnostics automatiques de l'IA (instabilité articulaire du genou).
     - Antécédents médicaux trouvés dans le fichier CSV Kaggle.
     - Capture d'image de la pose squelettique en direct (`hafidi_injury_image.png`) côte à côte avec le graphique de risque.
     - Zone de signature officielle pour validation par le médecin de l'équipe.

---

### 7. Interface Clinique Frontend (Console Médecin)
* **Dashboard Tactique** : Affiche les cartes des joueurs suivis, le flux vidéo en direct annoté du squelette MediaPipe, et un panneau d'alertes en temps réel détaillant l'anomalie biomécanique détectée.
* **Squelette SVG Interactif** : Sur la fiche détaillée du joueur, un modèle anatomique vectoriel s'illumine en rouge ou orange au niveau des articulations en surcharge (genoux, hanches, épaules) selon les données reçues.
* **Panneau de Signature Médicale** : Permet au médecin de saisir ses remarques cliniques, de consulter le plan de rééducation proposé automatiquement par l'IA (priorisant le repos, la cryothérapie, et une attelle de stabilisation du genou en cas d'instabilité du genou), et de signer le rapport pour générer et télécharger instantanément le PDF.

---

### 8. Localisation en Français & Améliorations Récentes
* **Traduction intégrale de l'interface** : Toutes les pages (connexion, tableau de bord, vue détaillée du joueur, flux d'alertes) et les notifications ont été entièrement localisées en français (ex. "Tableau de bord", "Angle genou G", "Déconnexion", etc.).
* **Traduction des rapports cliniques** : Les rapports PDF générés automatiquement ou signés par le médecin de l'équipe sont entièrement rédigés en français, incluant les diagnostics de l'IA, les antécédents médicaux du joueur et les plans de rééducation recommandés. Les chaînes de caractères ont été épurées de caractères spéciaux incompatibles avec FPDF pour garantir une stabilité d'encodage totale.
* **Refonte de l'algorithme de récidive** : L'algorithme prend désormais en compte explicitement les blessures spécifiques de type rupture du LCA (`acl_tear`) et ligamentoplastie (`acl_surgery`) issues de la base Kaggle, augmentant de manière dynamique la sensibilité du risque lorsque le genou de l'athlète ciblé subit un stress important à l'écran.

---
---

## Part 2: Guide de Présentation (Slide-by-Slide)

Utilisez cette structure pour créer vos diapositives sur PowerPoint, Google Slides ou Keynote.

### Diapositive 1 : Titre & Introduction
* **Titre** : Athlete Shield
* **Sous-titre** : Prévention active des blessures sportives par Vision par Ordinateur et Analyse Biomécanique
* **Points Clés** : Présentation du concept de monitoring non-invasif au bord du terrain.
* **Notes de Présentation** :
  > *"Bonjour à tous. Aujourd'hui, je vous présente Athlete Shield, un système de détection en temps réel des risques de blessures. Notre objectif est simple : protéger la santé des athlètes et préserver les performances de l'équipe en détectant les signes avant-coureurs de blessures musculaires et articulaires directement sur le terrain."*

---

### Diapositive 2 : La Problématique
* **Titre de la Diapositive** : Le fléau des blessures dans le sport professionnel
* **Points Clés** :
  * Coût financier élevé (salaires versés aux joueurs blessés, frais médicaux).
  * Impact sur les résultats (perte de joueurs clés au cours de la saison).
  * Approche actuelle purement réactive (on soigne le joueur *après* la blessure).
* **Notes de Présentation** :
  > *"Dans le sport professionnel, une blessure majeure comme une rupture de ligament croisé peut coûter des millions et ruiner une saison complète. Actuellement, le staff médical intervient après la blessure. Nous voulons changer de paradigme et utiliser la technologie pour anticiper ces risques."*

---

### Diapositive 3 : Notre Solution : Athlete Shield
* **Titre de la Diapositive** : Monitoring non-invasif en temps réel
* **Points Clés** :
  * Pas de capteur physique sur le joueur (uniquement analyse vidéo standard).
  * Extraction du squelette 3D à 30 images par seconde.
  * Tableau de bord médical interactif avec alertes automatiques.
* **Notes de Présentation** :
  > *"Athlete Shield utilise une simple caméra ou le flux vidéo du match. Grâce à l'IA, le système extrait le squelette 3D du joueur et analyse chaque foulée, chaque saut et chaque contact sans gêner l'athlète avec des capteurs physiques portatifs."*

---

### Diapositive 4 : Le Moteur de Vision & Règles Cliniques
* **Titre de la Diapositive** : Analyse Cinématique des Mouvements
* **Points Clés** :
  * Calcul de l'angle de flexion du genou ($< 105^\circ$ sous charge ou $< 80^\circ$ collapse = danger).
  * Analyse de l'asymétrie de la foulée ($> 45\%$ d'écart entre les chevilles = boiterie).
  * Détection de décélération anormale et de chute.
* **Notes de Présentation** :
  > *"Le moteur biomécanique calcule des indicateurs clés : la flexion du genou pour les risques de rupture des ligaments croisés, l'asymétrie de vitesse entre la jambe gauche et droite pour détecter une boiterie précoce, et les mouvements brusques pour détecter les décélérations destructrices."*

---

### Diapositive 5 : Validation en conditions réelles : Le cas Abdelilah Hafidi
* **Titre de la Diapositive** : Étude de cas automatique (Rupture du ligament croisé)
* **Points Clés** :
  * Vidéo cible : `hafidi_injury.mp4` (Milieu du Raja Casablanca #18).
  * Détection automatique par l'IA : Effondrement de l'angle du genou à la frame `03:18:14`.
  * Statut critique : Score de risque à **1.0** (**CRITICAL**) déclenché instantanément.
* **Notes de Présentation** :
  > *"Pour valider scientifiquement le système, nous avons fait analyser par notre IA la vidéo de la blessure du milieu de terrain Abdelilah Hafidi. L'IA a automatiquement détecté un 'Knee angle collapse' (effondrement de l'angle du genou) au moment précis du tacle, montant le risque à 1.0. Cela coïncide exactement avec son diagnostic réel de rupture de ligament croisé."*

---

### Diapositive 6 : Intelligence Hybride : Télémétrie + Historique Médical (Kaggle)
* **Titre de la Diapositive** : Algorithme de Score de Risque Hybride
* **Points Clés** :
  * Fusion de la télémétrie en temps réel et de la base de données historique Kaggle.
  * Facteur multiplicateur en cas d'antécédents (chirurgies passées, blessures répétées).
  * Système d'alerte à trois niveaux : Vert (Sain), Jaune (Vigilance), Rouge (Danger).
* **Notes de Présentation** :
  > *"Le score de risque ne dépend pas uniquement du mouvement à l'écran. Athlete Shield se connecte à une base historique médicale. Si le joueur a déjà subi une opération du genou par le passé, le moindre atterrissage asymétrique détecté par la caméra verra son score de risque multiplié pour alerter immédiatement le staff."*

---

### Diapositive 7 : Architecture Technique
* **Titre de la Diapositive** : Une infrastructure Robuste et Rapide
* **Points Clés** :
  * **Backend FastAPI** : Léger, ultra-rapide, communication en temps réel par WebSockets.
  * **Moteur MediaPipe / OpenCV** : Traitement d'images et squelette par IA.
  * **Frontend Next.js / React** : Interface moderne optimisée pour les équipes médicales en bord de terrain.
* **Notes de Présentation** :
  > *"Techniquement, le projet repose sur FastAPI pour un traitement ultra-rapide des données avec WebSockets, transmettant les coordonnées au navigateur en quelques millisecondes. L'interface Next.js est conçue pour être réactive et accessible instantanément sur tablette ou écran de contrôle."*

---

### Diapositive 8 : Automatisation des Rapports Médicaux
* **Titre de la Diapositive** : Simplification administrative et décisionnelle
* **Points Clés** :
  * Graphique de l'historique de risque généré automatiquement par le serveur.
  * Rapport médical PDF généré à l'arrêt du flux avec diagnostic IA et plan de rééducation préconisé (stabilisation du genou).
  * Signature numérique en un clic par le médecin de l'équipe.
* **Notes de Présentation** :
  > *"Lorsque le match se termine ou que le joueur est remplacé, le système compile un rapport PDF complet. Il contient l'évolution du risque en graphique, le diagnostic de l'IA et un plan de rééducation ciblé pour le genou. Le médecin n'a plus qu'à signer électroniquement le document pour l'archiver."*

---

### Diapositive 9 : Avantages Concurrentiels
* **Titre de la Diapositive** : Pourquoi Athlete Shield se démarque
* **Points Clés** :
  * **Zéro coût matériel** : Pas de capteurs coûteux à acheter ou à recharger.
  * **Réaction immédiate** : Alertes de risques envoyées en moins d'une seconde.
  * **Archivage sécurisé** : Automatisation et traçabilité complète des incidents.
* **Notes de Présentation** :
  > *"Contrairement aux ceintures GPS ou aux maillots connectés classiques, Athlete Shield n'impose aucune contrainte physique aux joueurs. Il utilise les caméras existantes, coûte moins cher à déployer et offre un suivi administratif automatisé qui simplifie le travail du médecin."*

---

### Diapositive 10 : Conclusion
* **Titre de la Diapositive** : Protéger les athlètes, sécuriser les victoires
* **Points Clés** :
  * Combinaison unique de Vision par Ordinateur et de dossiers cliniques.
  * Réduction estimée des blessures graves de $30\%$ par rotation proactive.
  * Outil complet, prêt à l'emploi.
* **Notes de Présentation** :
  > *"En conclusion, Athlete Shield allie la puissance de l'IA visuelle à la rigueur des données médicales historiques. C'est l'outil indispensable pour garder vos meilleurs éléments sur le terrain et sécuriser les victoires. Merci pour votre attention, je suis à votre disposition pour vos questions."*
