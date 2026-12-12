# CAHIER DES CHARGES & JIRA BACKLOG DÉTAILLÉ
## PROJET : ATHLETE SHIELD (DR. SAFETY)
### Plateforme Intelligente de Prévention et Détection Biomécanique des Blessures Sportives en Temps Réel
*Document de Pilotage Agile / Jira — Spécifications Fonctionnelles, Tableaux de Tâches, Sous-Tâches & Données Marocaines*

---

## 1. FICHE SIGNALÉTIQUE & CADRE DU PROJET

| Paramètre | Description Détaillée |
| :--- | :--- |
| **Intitulé du Projet** | **Athlete Shield (Dr. Safety) — Football Edition** |
| **Périmètre & Cible** | Clubs professionnels de la **Botola Pro Inwi (Maroc)** et sélections de la **FRMF** |
| **Finalité Métier** | Passer d'une médecine sportive réactive à une détection préventive en temps réel des risques de rupture (LCA, ischio-jambiers, entorses graves) par vision artificielle non invasive |
| **Méthodologie de Travail** | **Agile Scrum** (Sprints de 2 semaines, réunions de synchronisation, revues de sprint) |
| **Rôles Utilisateurs Cibles** | Médecins d'équipes, Kinésithérapeutes du sport, Préparateurs physiques, Entraîneurs |
| **Durée Estimée** | **8 à 10 Semaines** (réparties en 4 Sprints majeurs) |

---

## 2. TABLEAU DE BORD EXÉCUTIF DES EPICS (MACRO-VISION)

Ce tableau synthétise les grands chantiers du projet, leurs objectifs stratégiques et leur criticité.

| Référence Epic | Intitulé de l'Epic | Enjeu Stratégique & Valeur Métier | Criticité | Estimation |
| :--- | :--- | :--- | :--- | :--- |
| **EPIC-01** | **Refonte Architecturale & Modularité Backend** | Éliminer le code monolithique pour obtenir un système stable, modulable et maintenable | Bloquant (P0) | 21 SP |
| **EPIC-02** | **Pipeline de Streaming Vidéo Haute Performance** | Remplacer l'enregistrement temporaire d'images par un flux direct sans latence ni gel d'écran | Bloquant (P0) | 18 SP |
| **EPIC-03** | **Moteur Cinématique & Analyse Biomécanique 2.0** | Précision des mesures d'angles, filtrage anti-tremblement et règles d'alertes médicales génériques | Majeure (P1) | 26 SP |
| **EPIC-04** | **Base de Données & Persistance Relationnelle** | Stockage permanent des joueurs, des historiques médicaux, des alertes et des rapports signés | Majeure (P1) | 16 SP |
| **EPIC-05** | **Banque de Données Football Marocain (Botola & FRMF)** | Intégration de profils réels des clubs de Botola Pro Inwi, historiques de blessures et vidéos réelles | Majeure (P1) | 20 SP |
| **EPIC-06** | **Interface Utilisateur Moderne (Next.js) & Gestion d'État** | Ergonomie de terrain pour le staff médical, découpage en composants légers et fluidité HUD | Moyenne (P2) | 18 SP |
| **EPIC-07** | **Génération de Bilans Médicaux & Signature Numérique** | Édition de rapports cliniques PDF officiels avec protocole de reprise d'entraînement et valeur légale | Moyenne (P2) | 13 SP |
| **EPIC-08** | **Sécurité, Droits d'Accès & Confidentialité Médicale** | Protection des données médicales des athlètes avec rôles distincts (Médecin vs Entraîneur) | Moyenne (P2) | 13 SP |
| **EPIC-09** | **Conteneurisation (Docker), Tests de Validation & CI/CD** | Déploiement en 1 clic sur tout serveur de club, robustesse logicielle et automatisation | Majeure (P1) | 21 SP |

---

## 3. TABLEAUX DÉTAILLÉS DES TÂCHES ET SOUS-TÂCHES JIRA

---

### EPIC-01 : Refonte Architecturale & Modularité Backend

> **Objectif** : Transformer le serveur d'un seul fichier volumineux vers une architecture propre en couches indépendantes.

| ID Ticket | Type | Titre de la Tâche | Description Fonctionnelle & Technique | Sous-Tâches Opérationnelles | Livrables Attendus | Priorité | Charge |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **ATH-101** | Tâche | **Décomposition en architecture modulaire** | Séparer la couche de présentation (API), la logique métier (Services) et l'accès aux données | 1. Créer la structure de répertoires standardisée (`api`, `services`, `models`, `core`).<br>2. Extraire la configuration globale et les variables d'environnement.<br>3. Répartir les routes dans des fichiers dédiés (`joueurs`, `alertes`, `rapports`, `flux`).<br>4. Réduire le point d'entrée principal à un script d'initialisation léger. | Structure de dossiers propre et aucun fichier dépassant 250 lignes | **P0 (Bloquant)** | 8 SP |
| **ATH-102** | Tâche | **Gestion centralisée des erreurs et journaux (Logs)** | Éliminer les blocages silencieux et enregistrer l'activité du système dans des fichiers d'audit | 1. Mettre en place un intercepteur global des exceptions serveur.<br>2. Normaliser les réponses d'erreurs au format standardisé.<br>3. Configurer un système de logs horodatés avec niveaux d'alerte (Information, Avertissement, Erreur Critique). | Journal d'audit traçable et messages d'erreurs explicites pour l'interface | **P1 (Majeure)** | 5 SP |
| **ATH-103** | Story | **Supervision asynchrone des analyses vidéo** | Permettre de lancer, mettre en pause et stopper l'analyse vidéo comme un service d'arrière-plan sécurisé | 1. Remplacer les sous-processus système par des tâches de travail en mémoire gérées.<br>2. Créer une file d'attente de distribution directe vers les WebSockets.<br>3. Assurer la libération systématique des ressources de caméra à la fermeture. | Démarrage et arrêt instantané sans processus orphelin en mémoire | **P1 (Majeure)** | 8 SP |

---

### EPIC-02 : Pipeline de Streaming Vidéo Haute Performance

> **Objectif** : Assurer une transmission vidéo temps réel fluide (30 images par seconde) sans écriture sur disque.

| ID Ticket | Type | Titre de la Tâche | Description Fonctionnelle & Technique | Sous-Tâches Opérationnelles | Livrables Attendus | Priorité | Charge |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **ATH-201** | Story | **Diffusion vidéo directe en mémoire (MJPEG)** | Diffuser le flux vidéo avec le squelette vectoriel directement en streaming HTTP continu | 1. Mettre en place l'encodage des images directement dans la mémoire vive.<br>2. Créer le point de diffusion en continu avec en-têtes vidéo standardisées.<br>3. Supprimer tout enregistrement de fichier temporaire sur le disque.<br>4. Brancher la fenêtre vidéo de l'interface sur ce flux continu. | Affichage fluide à 30 FPS sans saccade, ni blocage de fichier sous Windows | **P0 (Bloquant)** | 8 SP |
| **ATH-202** | Tâche | **Prise en charge universelle des sources vidéo** | Rendre le système capable d'analyser indifféremment une caméra de terrain, un fichier vidéo ou un lien internet | 1. Créer un gestionnaire universel de capture vidéo.<br>2. Intégrer la lecture sécurisée de flux web et de vidéos de match locales.<br>3. Mettre en place une protection contre les coupures de signal caméra avec reconnexion automatique. | L'analyseur s'adapte à toute source vidéo sans plantage | **P1 (Majeure)** | 5 SP |
| **ATH-203** | Tâche | **Instantané photographique de l'incident (Freeze-Frame)** | Capturer automatiquement l'image haute définition au moment précis de l'apparition de l'alerte | 1. Détecter le pic de dangerosité et figer l'image correspondante.<br>2. Enregistrer l'image nette avec superposition des articulations en rouge.<br>3. Lier cette capture à la fiche d'alerte et au rapport d'accident. | Image de preuve médicale enregistrée et téléchargeable pour le médecin | **P2 (Moyenne)** | 5 SP |

---

### EPIC-03 : Moteur Cinématique & Analyse Biomécanique 2.0

> **Objectif** : Détecter avec exactitude les anomalies de mouvement (angles articulaires, boiterie, chutes) sans fausses alertes.

| ID Ticket | Type | Titre de la Tâche | Description Fonctionnelle & Technique | Sous-Tâches Opérationnelles | Livrables Attendus | Priorité | Charge |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **ATH-301** | Tâche | **Suppression des données codées en dur (Généralisation)** | Rendre l'algorithme d'analyse universel et indépendant de tout joueur ou couleur de maillot prédéfinie | 1. Supprimer les filtres de couleurs associés à des clubs spécifiques.<br>2. Éliminer les valeurs de vitesse simulées au hasard.<br>3. Permettre d'assigner l'athlète suivi dynamiquement depuis la console. | Moteur impartial capable d'analyser n'importe quel joueur sur le terrain | **P0 (Bloquant)** | 5 SP |
| **ATH-302** | Story | **Filtre de stabilisation et réduction du bruit visuel** | Éliminer les tremblements parasites des repères squelettiques pour fiabiliser les calculs | 1. Appliquer un filtre mathématique de lissage temporel sur les coordonnées 3D.<br>2. Ignorer les articulations cachées ou de visibilité insuffisante.<br>3. Exiger que l'anomalie se répète sur plusieurs images consécutives avant de déclencher l'alarme. | Disparition des fausses alertes provoquées par les mouvements d'occultation | **P1 (Majeure)** | 8 SP |
| **ATH-303** | Story | **Algorithmes avancés de diagnostic articulaire** | Enrichir l'arsenal de détection pour les traumatismes fréquents dans le football moderne | 1. Détecter l'effondrement médial du genou (Valgus dynamique, signe de rupture LCA).<br>2. Mesurer l'indice d'asymétrie de la foulée entre la jambe gauche et droite.<br>3. Détecter la posture de protection de l'épaule (bras collé au buste).<br>4. Mesurer la déviation d'équilibre et les pertes d'appui brutales. | Alertes qualifiées médicalement (Genou, Cheville, Buste, Épaule) | **P1 (Majeure)** | 8 SP |
| **ATH-304** | Tâche | **Algorithme d'évaluation globale du risque (Risk Index)** | Calculer une note de 0 à 100% combinant le danger visuel immédiat et les antécédents du joueur | 1. Formaliser la table de pondération mathématique des anomalies.<br>2. Majorer le score si l'articulation en souffrance a déjà subi une intervention passée.<br>3. Définir les 4 statuts clairs : Normal (Vert), Vigilance (Jaune), Risque Élevé (Orange), Danger Critique (Rouge). | Score de risque transparent, explicite et justifié par des critères mesurables | **P2 (Moyenne)** | 5 SP |

---

### EPIC-04 : Base de Données & Persistance Relationnelle

> **Objectif** : Sauvegarder de manière sécurisée et définitive toutes les fiches joueurs, alertes et rapports médicaux.

| ID Ticket | Type | Titre de la Tâche | Description Fonctionnelle & Technique | Sous-Tâches Opérationnelles | Livrables Attendus | Priorité | Charge |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **ATH-401** | Tâche | **Modélisation du schéma de base de données** | Structurer les tables relationnelles pour garantir la cohérence des dossiers sportifs et cliniques | 1. Table `Équipes` (nom, club, division, emblème officiel).<br>2. Table `Joueurs` (identité, numéro, poste, date de naissance, mensurations).<br>3. Table `Historique Médical` (type de lésion, date, chirurgie subie, durée d'arrêt).<br>4. Table `Alertes de Match` (horodatage, articulation ciblée, score, photo).<br>5. Table `Rapports Signés` (diagnostic médecin, plan de soin, lien du document PDF). | Schéma relationnel complet avec relations et clés étrangères | **P0 (Bloquant)** | 6 SP |
| **ATH-402** | Tâche | **Mise en place des migrations automatisées** | Disposer d'un outil de suivi des évolutions de la base de données sans perte d'information | 1. Installer le module de gestion de versions de base de données.<br>2. Générer le script initial d'installation de la structure.<br>3. Automatiser l'application des tables lors du premier démarrage du système. | Base de données auto-déployable sur tout nouvel ordinateur sans manipulation manuelle | **P1 (Majeure)** | 5 SP |
| **ATH-403** | Tâche | **Couche de services et gestion des données (CRUD)** | Fournir aux composants de l'application des passerelles sécurisées pour consulter et modifier les données | 1. Développer les fonctions d'enregistrement et recherche de joueurs.<br>2. Créer l'historisation continue des alertes émises en direct.<br>3. Structurer la consultation et l'archivage des rapports médicaux validés. | Opérations de données transparentes et sécurisées contre les erreurs de saisie | **P1 (Majeure)** | 5 SP |

---

### EPIC-05 : Banque de Données Football Marocain (Botola & FRMF)

> **Objectif** : Adapter la solution spécifiquement au football marocain avec les vrais effectifs de Botola Pro Inwi et sélections.

| ID Ticket | Type | Titre de la Tâche | Description Fonctionnelle & Technique | Sous-Tâches Opérationnelles | Livrables Attendus | Priorité | Charge |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **ATH-501** | Story | **Extraction automatisée des données de la Botola Pro Inwi** | Constituer la base réelle des 16 clubs marocains avec leurs effectifs officiels et historiques de blessures | 1. Programmer l'outil de collecte des données depuis les sources sportives ouvertes.<br>2. Récupérer les effectifs (Raja, Wydad, AS FAR, Berkane, FUS, etc.) avec photos et postes.<br>3. Extraire les antécédents médicaux réels déclarés (ligaments, déchirures, ménisques).<br>4. Insérer ces profils dans la base de données de l'application. | Base de données marocaine avec plus de 300 fiches de joueurs professionnels réels | **P1 (Majeure)** | 8 SP |
| **ATH-502** | Story | **Constitution de la bibliothèque vidéo d'entraînement et de match** | Rassembler des séquences vidéo réelles issues du football marocain pour calibrer l'outil | 1. Collecter des extraits vidéo représentatifs des matchs de Botola Pro (Arryadia TNT).<br>2. Intégrer des séances d'entraînement des Lions de l'Atlas au Complexe Mohammed VI.<br>3. Étiqueter chaque séquence selon le geste analysé (course, pivot, freinage, duel). | Catalogue de tests vidéo réels marocains prêt pour les démonstrations | **P1 (Majeure)** | 7 SP |
| **ATH-503** | Tâche | **Interface d'administration médicale du club** | Permettre aux médecins de clubs marocains de renseigner ou mettre à jour les dossiers de leurs joueurs | 1. Créer le formulaire web de mise à jour des fiches médicales.<br>2. Permettre la sélection rapide de la zone anatomique et des soins passés.<br>3. Mettre à jour immédiatement la sensibilité de l'algorithme pour ce joueur. | Dossier médical modifiable en quelques clics par le docteur de l'équipe | **P2 (Moyenne)** | 5 SP |

---

### EPIC-06 : Interface Utilisateur Moderne (Next.js) & Gestion d'État

> **Objectif** : Proposer un cockpit médical ergonomique, rapide et utilisable directement sur tablette au bord de la pelouse.

| ID Ticket | Type | Titre de la Tâche | Description Fonctionnelle & Technique | Sous-Tâches Opérationnelles | Livrables Attendus | Priorité | Charge |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **ATH-601** | Tâche | **Mise en place d'un gestionnaire d'état réactif** | Unifier le partage d'informations entre toutes les pages sans lenteur ni rechargement | 1. Centraliser les données de télémétrie du joueur en cours de suivi.<br>2. Gérer le flux des alertes en direct dans un espace partagé réactif.<br>3. Sauvegarder les préférences d'affichage (mode sombre, volume des alertes sonores). | Interface ultra-rapide et synchronisée sans perte de données | **P1 (Majeure)** | 5 SP |
| **ATH-602** | Tâche | **Découpage modulaire des écrans complexes** | Scinder les composants volumineux en briques simples, testables et réutilisables | 1. Isoler le composant Squelette Interactif SVG.<br>2. Isoler la fenêtre de diffusion vidéo et télémétrie.<br>3. Isoler les jauges de flexion angulaire et de vitesse de course.<br>4. Isoler la boîte de dialogue de signature de rapport médical. | Code frontend propre, composants courts (< 180 lignes) et faciles à maintenir | **P1 (Majeure)** | 5 SP |
| **ATH-603** | Story | **Résilience réseau & Reconnexion automatique** | Garantir la continuité de service même en cas de coupure temporaire du réseau 4G/Wi-Fi du stade | 1. Mettre en place un protocole de reconnexion automatique en cas de rupture de flux.<br>2. Afficher un témoin visuel clair de l'état de synchronisation en haut de l'écran.<br>3. Sécuriser le composant sonore d'alerte pour ne jamais bloquer le navigateur. | Expérience utilisateur fluide et tolérante aux instabilités de connexion | **P1 (Majeure)** | 4 SP |
| **ATH-604** | Tâche | **Localisation trilingue (Français, Arabe, Anglais)** | Offrir une interface entièrement traduisible adaptée au contexte linguistique marocain | 1. Créer les tables de correspondances de textes en Français, Arabe et Anglais.<br>2. Assurer l'orientation de lecture de droite à gauche pour la langue arabe.<br>3. Permettre le changement de langue instantané d'un simple clic. | Système accessible dans les deux langues officielles du sport marocain | **P3 (Mineure)** | 4 SP |

---

### EPIC-07 : Génération de Bilans Médicaux & Signature Numérique

> **Objectif** : Éditer des rapports médicaux irréprochables, personnalisés selon la blessure et infalsifiables.

| ID Ticket | Type | Titre de la Tâche | Description Fonctionnelle & Technique | Sous-Tâches Opérationnelles | Livrables Attendus | Priorité | Charge |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **ATH-701** | Tâche | **Générateur PDF haute définition et charte clinique** | Produire des documents médicaux au rendu graphique professionnel digne des cliniques d'élite | 1. Isoler la création du PDF dans un service indépendant et performant.<br>2. Corriger le support natif des caractères accentués et polices typographiques élégantes.<br>3. Intégrer les logos de la fédération, du club, la photo de l'incident et la courbe d'effort. | Rapport PDF prêt pour impression ou partage par messagerie sécurisée | **P1 (Majeure)** | 5 SP |
| **ATH-702** | Story | **Protocoles cliniques de rééducation et nutrition dynamiques** | Générer automatiquement des recommandations de soins sur-mesure selon la pathologie détectée | 1. Établir le catalogue de protocoles adaptés (LCA, ischio-jambiers, entorse, luxation).<br>2. Préciser le calendrier prévisionnel de reprise sportive en 4 étapes clés.<br>3. Intégrer les conseils de nutrition sportive et d'hydratation spécifiques à la guérison. | Recommandations médicales cohérentes et immédiatement exploitables par le kiné | **P1 (Majeure)** | 5 SP |
| **ATH-703** | Tâche | **Zone de signature tactile & Empreinte de sécurité** | Permettre au médecin de signer le document directement à l'écran et sceller le fichier | 1. Intégrer une zone de signature manuscrite tactile (souris ou stylet/doigt sur tablette).<br>2. Apposer la signature numérique dans l'encadré dédié du rapport.<br>3. Générer un identifiant cryptographique unique garantissant l'intégrité du document. | Fichier PDF signé électroniquement avec valeur d'archive officielle | **P2 (Moyenne)** | 3 SP |

---

### EPIC-08 : Sécurité, Droits d'Accès & Confidentialité Médicale

> **Objectif** : Protéger les données de santé des athlètes conformément aux règles de secret médical.

| ID Ticket | Type | Titre de la Tâche | Description Fonctionnelle & Technique | Sous-Tâches Opérationnelles | Livrables Attendus | Priorité | Charge |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **ATH-801** | Story | **Authentification sécurisée par jeton chiffré (JWT)** | Restreindre l'accès à la plateforme médicale aux seuls utilisateurs dûment habilités | 1. Mettre en place la vérification sécurisée des mots de passe chiffrés.<br>2. Générer des jetons d'accès temporaires et renouvelables.<br>3. Verrouiller les points d'accès de l'application en cas de session expirée. | Connexion sécurisée répondant aux normes de protection logicielle | **P1 (Majeure)** | 5 SP |
| **ATH-802** | Story | **Gestion des rôles (Médecin vs Entraîneur)** | Adapter les écrans et permissions selon les responsabilités professionnelles de l'utilisateur | 1. Définir le profil **Médecin / Kiné** : accès complet, modifications médicales et signatures.<br>2. Définir le profil **Entraîneur / Staff** : vision macro des risques et alertes de remplacement, sans accès aux dossiers chirurgicaux confidentiels.<br>3. Définir le profil **Administrateur** : gestion des caméras et des comptes. | Respect strict du secret médical entre le personnel soignant et technique | **P2 (Moyenne)** | 5 SP |
| **ATH-803** | Tâche | **Verrouillage des accès réseau externes** | Bloquer les connexions non autorisées provenant d'adresses inconnues | 1. Restreindre la liste des domaines web autorisés à communiquer avec le serveur.<br>2. Mettre en place un bouclier limitant les tentatives répétées de connexion abusive. | Protection du serveur contre les tentatives d'intrusion | **P2 (Moyenne)** | 3 SP |

---

### EPIC-09 : Conteneurisation (Docker), Tests de Validation & CI/CD

> **Objectif** : Assurer un déploiement clé en main en une seule commande et valider la fiabilité logicielle par des tests.

| ID Ticket | Type | Titre de la Tâche | Description Fonctionnelle & Technique | Sous-Tâches Opérationnelles | Livrables Attendus | Priorité | Charge |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **ATH-901** | Story | **Déploiement complet en 1 clic via Docker Compose** | Permettre d'installer la solution sur n'importe quel ordinateur portable ou serveur sans configuration manuelle | 1. Créer le conteneur du serveur Python avec les moteurs d'intelligence artificielle configurés.<br>2. Créer le conteneur de l'interface Next.js optimisé pour la production.<br>3. Rédiger le fichier d'orchestration global reliant l'interface, le serveur et les fichiers stockés.<br>4. Fournir les modèles de fichiers de configuration d'exemple. | Lancement du projet complet avec la simple commande `docker compose up` | **P0 (Bloquant)** | 8 SP |
| **ATH-902** | Tâche | **Banc de tests unitaires et biomécaniques** | Valider automatiquement l'exactitude des calculs géométriques et des règles d'alerte | 1. Écrire des tests vérifiant les formules de calcul d'angle articulaire.<br>2. Tester la réaction du système face aux cas de chute, d'arrêt brutal et d'asymétrie.<br>3. Tester la génération correcte des documents PDF et la validité des flux de données. | Taux de couverture de test supérieur à 80% sur les modules vitaux | **P1 (Majeure)** | 8 SP |
| **ATH-903** | Tâche | **Automatisation des vérifications & Documentation complète** | Mettre en place la validation automatique à chaque modification et rédiger les manuels d'usage | 1. Mettre en place un robot de contrôle qualité vérifiant le code à chaque mise à jour.<br>2. Rédiger le manuel d'installation et d'utilisation pas-à-pas.<br>3. Publier la documentation interactive des interfaces de programmation (Swagger). | Documentation complète et code garanti sans régression | **P2 (Moyenne)** | 5 SP |

---

## 4. PLAN STRATÉGIQUE DES DONNÉES DU FOOTBALL MAROCAIN

Ce chapitre détaille précisément la provenance des données réelles, les clubs ciblés et les critères d'évaluation adaptés au championnat marocain.

### A. Référentiel des Clubs Cibles de la Botola Pro Inwi

| Club Cible | Ville & Stade | Catégorie de Données à Collecter | Données Spécifiques Disponibles |
| :--- | :--- | :--- | :--- |
| **Raja Club Athletic (RCA)** | Casablanca (Complexe Mohammed V) | Effectif complet, numéros de maillots, antécédents médicaux récents | Historiques documentés de blessures au genou (ex: cas Hafidi, Benhalib) |
| **Wydad Athletic Club (WAC)** | Casablanca (Complexe Mohammed V) | Effectif complet, postes des joueurs, fiches biométriques officielles | Historiques de traumatismes articulaires et musculaires en compétitions CAF |
| **AS FAR (Forces Armées Royales)** | Rabat (Complexe Prince Moulay Abdellah) | Effectif complet, charges athlétiques, données de vitesse et endurance | Équipe à haute intensité athlétique, idéale pour calibrer les seuils de fatigue |
| **Renaissance Sportive de Berkane (RSB)**| Berkane (Stade Municipal) | Effectif complet, historique de participations africaines, temps de jeu | Données sur la répétition des matchs et gestion des blessures de fatigue |
| **FUS Rabat (Fath Union Sport)** | Rabat (Stade Moulay Hassan) | Effectif et académie des jeunes talents | Données de référence sur la prévention des blessures chez les jeunes espoirs |
| **Moghreb Association Sportive (MAS)** | Fès (Complexe Sportif de Fès) | Effectif professionnel et fiches descriptives de postes | Complément d'évaluation sur les déplacements et schémas tactiques |

---

### B. Matrice des Traumatismes Fréquents en Botola Pro & Détection Associée

| Type de Blessure Fréquente | Incidence & Contexte Footballistique | Indicateur Cinématique Détecté | Seuil d'Alerte Déclenché | Facteur Historique Associé |
| :--- | :--- | :--- | :--- | :--- |
| **Rupture du Ligament Croisé Antérieur (LCA)** | Pivot brusque, réception de saut, blocage du pied sur pelouse | Effondrement de l'angle de flexion du genou avec inclinaison latérale | Angle de flexion < 105° sous charge ou Valgus médial excessif | Antécédent de chirurgie du genou (+35% au score de risque) |
| **Déchirure des Ischio-Jambiers** | Sprint à haute intensité, décélération violente en contre-attaque | Freinage instantané anormal ou chute brutale de la vitesse en pleine course | Décélération rapide de >0.8 unité à 0.1 en moins de 0.3s | Blessure musculaire passée à la cuisse (+30% au score) |
| **Entorse Sévère de la Cheville** | Mauvais appui, tacle appuyé, asymétrie de foulée compensatoire | Différence anormale de vitesse de déplacement entre les deux chevilles | Asymétrie de la vitesse de foulée gauche/droite > 45% | Antécédent d'entorse ou instabilité de cheville (+25%) |
| **Traumatisme Acromio-Claviculaire (Épaule)**| Chute violente après duel aérien, contact rugueux | Inclinaison du buste et repli du bras contre le thorax (position antalgique)| Écart de hauteur d'épaules > 0.05 + main figée au torse | Antécédent de luxation d'épaule (+30% au score) |

---

### C. Protocole de Collecte des Flux Vidéo Marocains

| Source Vidéo | Type de Contenu Exploité | Rôle dans le Projet | Méthode d'Acquisition Recommandée |
| :--- | :--- | :--- | :--- |
| **Arryadia TNT (SNRT)** | Résumés officiels de matchs de Botola Pro Inwi (Haute Définition 1080p) | Validation de la détection lors de situations de jeu réelles et duels | Découpage des séquences d'action par segment horodaté |
| **Sélection Nationale FRMF (Complexe Maâmora)**| Séances d'entraînement ouvertes des Lions de l'Atlas (Plans larges 4K) | Étalonnage précis des repères anatomiques sans masque visuel de foule | Analyse des ateliers de course rectiligne et changements de direction |
| **Médias de Clubs (RCA TV, Wydad TV, FAR TV)**| Vidéos de préparation athlétique en salle de musculation et réathlétisation | Modélisation des amplitudes articulaires normales à l'effort | Étude des flexions contrôlées (squats, fentes, sauts sur plots) |

---

## 5. CALENDRIER DE LIVRAISON PAR SPRINT (CHRONOGRAMME)

```
SPRINT 1 (Semaines 1 & 2) : Fondations & Fluidité
├── Refonte architecturale du serveur (ATH-101)
├── Streaming vidéo direct en mémoire MJPEG sans écriture disque (ATH-201)
├── Modélisation de la base de données relationnelle (ATH-401)
└── Conteneurisation complète du projet sous Docker Compose (ATH-901)

SPRINT 2 (Semaines 3 & 4) : Précision Cinématique & Données Réelles
├── Suppression des valeurs codées en dur pour les joueurs et maillots (ATH-301)
├── Filtrage anti-tremblement des repères MediaPipe (ATH-302)
├── Collecte des données réelles des clubs de la Botola Pro Inwi (ATH-501)
└── Ingestion des extraits vidéo réels de football marocain (ATH-502)

SPRINT 3 (Semaines 5 & 6) : Persistance & Expérience Utilisateur
├── Système de migrations de base de données Alembic (ATH-402)
├── Gestion d'état globale et réactive de l'interface web (ATH-601)
├── Découpage des composants visuels du Dashboard et Squelette (ATH-602)
└── Reconnexion automatique du flux en cas d'instabilité réseau (ATH-603)

SPRINT 4 (Semaines 7 & 8) : Rapports Cliniques, Sécurité & Validation
├── Moteur de génération des bilans médicaux PDF haute fidélité (ATH-701)
├── Protocoles de rééducation et plans nutritionnels dynamiques (ATH-702)
├── Authentification sécurisée des médecins et entraîneurs (ATH-801, ATH-802)
└── Exécution de la suite de tests automatisés et recette finale (ATH-902, ATH-903)
```

---

## 6. MATRICE DE GESTION DES RISQUES PROJET

| Risque Identifié | Impact | Probabilité | Stratégie de Prévention & Résolution |
| :--- | :--- | :--- | :--- |
| **Chute de framerate due à la charge du modèle MediaPipe** | Majeur | Moyenne | Redimensionner l'image de travail à 640x480 pixels et déléguer le dessin des repères au GPU ou en mémoire |
| **Faux positifs lors des contacts physiques entre plusieurs joueurs** | Modéré | Élevée | Introduire un filtre de persistance temporelle imposant que l'anomalie soit visible pendant au moins 4 images d'affilée |
| **Coupure réseau Wi-Fi/4G lors d'une utilisation sur le terrain** | Majeur | Moyenne | Mettre en place un mécanisme de reconnexion automatique en arrière-plan sans bloquer l'écran de consultation |
| **Manque de données médicales publiques sur certains joueurs** | Faible | Élevée | Proposer un profil type standard basé sur le poste de jeu et permettre l'édition manuelle directe par le médecin du club |
| **Incompatibilité de polices de caractères sur les rapports PDF** | Faible | Faible | Embarquer directement une police vectorielle standardisée (ex: DejaVuSans) garantissant le support de tous les accents |

---

## 7. CRITÈRES DE VALIDATION FINALE (DEFINITION OF DONE)

Pour qu'une tâche soit considérée comme **Terminée (Done)** selon les standards du projet :
1. ✅ Le code source est structuré et ne contient aucune donnée codée en dur (hardcodée).
2. ✅ La fonctionnalité a été testée et ne génère aucun message d'erreur ou d'avertissement dans les journaux système.
3. ✅ Le flux vidéo fonctionne sans aucun enregistrement de fichier temporaire sur le disque de la machine.
4. ✅ Les rapports générés sont conformes à la charte médicale et téléchargeables instantanément.
5. ✅ La documentation correspondante a été mise à jour dans le cahier de bord du projet.
