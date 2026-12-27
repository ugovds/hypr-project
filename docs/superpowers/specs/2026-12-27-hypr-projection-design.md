# HyprProject — Document de conception

**Date :** 2026-12-27  
**Statut :** Approuvé  
**Cible :** Ubuntu 24.04.5 LTS · Wayland · Hyprland 0.57.2 (`hyprland.lua`)

---

## 1. Intention et contexte

**HyprProject** est une application desktop dédiée à la gestion de la projection et du multi-écrans sous Hyprland.

Au quotidien, deux scénarios reviennent sans cesse :
- **Au bureau**, utiliser uniquement l'écran externe (`HDMI-A-1`, Iiyama PL3480WQ 34") en désactivant `eDP-1` afin de profiter pleinement de l'UWQHD (`3440×1440`).
- **En présentation à l'université**, brancher un vidéoprojecteur et basculer immédiatement en mode **Miroir**, tout en gardant la possibilité d'ajuster finement l'agencement, la résolution, la fréquence (Hz), l'échelle et la rotation pour n'importe quel écran.

Aujourd'hui, `nwg-displays` écrit dans `~/.config/hypr/monitors.conf`, qui n'est plus rechargé par `~/.config/hypr/hyprland.lua` et contient un état incohérent (`mirror` + `disable` sur la même sortie). HyprProject remplace ce flux par une interface moderne, animée et fiable qui applique les changements en direct et les persiste proprement en Lua.

---

## 2. Objectifs, non-objectifs et anti-objectifs

### Objectifs
- **4 modes de projection immédiats** : `PC seul`, `Étendre`, `Miroir`, `Externe seul`.
- **Profils enregistrés (CRUD)** : sauvegarder, appliquer, renommer et supprimer des profils nommés (ex. *Bureau UWQHD*, *Présentation Fac*, *Double écran*), sans processus permanent en arrière-plan.
- **Chorégraphie spatiale pilotée au scroll** :
  - En haut (`scroll = 0`), les écrans réels flottent au centre avec leur vrai fond d'écran en direct et un léger parallaxe 3D au survol.
  - En scrollant vers le bas, les écrans remontent fluidement s'épingler en bandeau cinéma fixe en haut de la fenêtre pendant que le panneau de réglages complets s'élève dessous.
- **Aperçu réel en direct ("voir la vue que tu auras")** : fond d'écran actif (`swww query` + fallback) affiché dans les châssis, bascule `Aperçu bureau Hyprland / Fond pur`, et prévisualisation instantanée au survol/clic de la résolution (cadrage + nombre de colonnes simulées), de l'échelle (taille de la barre et des fenêtres) et de la rotation (pivot physique du moniteur).
- **Positionnement complet** : glisser-déposer avec aimantation magnétique et bouton `Inverser gauche ↔ droite` en mode `Étendre`.
- **Sécurité anti-écran-noir** : interdiction de désactiver le dernier écran actif, ordonnancement sûr (activation de la sortie cible avant désactivation de la sortie sortante), persistance atomique et bandeau de **confirmation 15 s avec retour arrière automatique**.
- **Réactivité à chaud en session ouverte** : écoute du socket événementiel Hyprland (`.socket2.sock`) *uniquement pendant que la fenêtre est ouverte* pour refléter instantanément un branchement/débranchement de câble HDMI/DP.

### Non-objectifs
- **Aucun daemon permanent** en arrière-plan au démarrage de Hyprland (l'utilisateur a retenu le niveau « Application + Profils enregistrés »).
- Pas de support X11, GNOME, KDE ou Windows en v1 (l'architecture isole tout de même le backend Hyprland derrière un adaptateur clair pour une évolution future).
- Pas de diffusion sans fil (Miracast, AirPlay, Chromecast).

### Anti-objectifs (ce qui rendrait le projet raté même s'il fonctionne)
- **Esthétique « IA générique »** : aucun point lumineux clignotant, aucune LED colorée, aucun logo carré dans le coin supérieur gauche, aucune couleur néon SaaS, aucun menu déroulant natif `<select>`.
- **Agression visuelle nocturne ou manque de relief** : pas de thème clair éblouissant ni de fond `#000000` plat qui noie un fond d'écran noir.
- **Écran noir irrécupérable** après un clic sur `Appliquer`.
- **Modification destructrice ou silencieuse** de `~/.config/hypr/hyprland.lua`.

---

## 3. Contraintes techniques vérifiées sur la machine

- **Système :** Ubuntu 24.04.5 LTS, session Wayland (`WAYLAND_DISPLAY=wayland-1`).
- **Compositeur :** **Hyprland 0.57.2** configuré en Lua (`~/.config/hypr/hyprland.lua`).
- **API Lua officielle vérifiée** (`/usr/share/hypr/stubs/hl.meta.lua`, type `HL.MonitorSpec`) :
  - Champs supportés par `hl.monitor({...})` : `output`, `mode`, `position`, `scale`, `transform`, `mirror`, `disabled`, `vrr`, `bitdepth`.
  - Application dynamique via `hyprctl eval "hl.monitor({ ... })"`.
  - Lecture des sorties (actives et inactives) via `hyprctl monitors all -j`.
  - Socket d'événements : `$XDG_RUNTIME_DIR/hypr/$HYPRLAND_INSTANCE_SIGNATURE/.socket2.sock`.
- **Matériel actuel détecté :**
  - `eDP-1` : dalle intégrée `1920×1080@60.00Hz` (`47.99Hz` dispo), ratio 16:9, sans `serial`.
  - `HDMI-A-1` : `Iiyama North America PL3480WQ` (serial `1222535100116`), `3440×1440@60.00Hz` (UWQHD), `2560×1440@120.00Hz`, `1920×1080@120.00Hz`, HDR matériel disponible.
- **Détection du fond d'écran :** `swww query` retourne actuellement `/home/ugovds/Images/wallpapers/the_great_wave_of_kanagawa_black_and_white.jpg` (fallback : `~/.config/hypr/wallpaper_effects/.wallpaper_current`, puis dégradé studio neutre).
- **Environnement de build :** Node `v24.21.0`, npm `11.19.0` disponibles.
- **Raccourci clavier :** `SUPER + P` est déjà occupé par `toggle pseudo (dwindle)` dans `hyprland.lua`. Raccourci optionnel proposé : `SUPER + SHIFT + P` (jamais ajouté sans confirmation).
- **Flags Electron Wayland :** `--ozone-platform-hint=auto --enable-features=WaylandWindowDecorations` (cohérents avec les règles existantes dans `hyprland.lua`).

---

## 4. Approches envisagées et choix retenu

| Option | Résumé | Compromis |
|---|---|---|
| **A — Python + GTK4 / Libadwaita** | Déjà installé, natif Wayland, démarrage < 0,2 s, faible RAM (~35 Mo). | Liberté limitée pour des transitions spatiales et du motion design sur mesure. |
| **B — Electron + React + TypeScript + Framer Motion** *(retenue)* | Liberté maximale en design, typographie, ombres studio, parallaxe 3D et chorégraphie au scroll fluide. Node 24/npm prêts. | Téléchargement binaire Electron (~100 Mo), empreinte mémoire plus élevée (~150–250 Mo), lancement ~1 s. |
| **C — Python + PySide6 (Qt6)** | Déjà installé, `QGraphicsView` pratique pour le drag-and-drop. | Habillage visuel (QSS) lourd et daté pour obtenir un rendu studio moderne. |

**Choix validé par l'utilisateur : Option B (Electron + React + TypeScript + Framer Motion)**, car la qualité visuelle et les animations fluides priment sur la légèreté minimale.

---

## 5. Expérience utilisateur et direction artistique

### Palette « Studio Graphite Sombre » (reposante de nuit, fort relief)
- **Scène radiale :** `#2D3038` (centre doux) → `#1B1D23` (intermédiaire) → `#101115` (périphérie). Ce halo graphite décolle nettement les châssis noirs et *La Grande Vague* sans jamais éblouir.
- **Châssis moniteurs :** anodisé `#1F2127` / `#0D0E11` avec liseré métallique `rgba(255,255,255,0.16)` (relevé à `rgba(255,255,255,0.58)` à la sélection).
- **Chrome translucide (pilules & panneau de réglages) :** `rgba(18,19,24,0.76)`–`rgba(14,15,19,0.97)` avec `backdrop-filter: blur(18–22px)` et bordures `rgba(255,255,255,0.11)`.
- **Contraste d'état actif :** inversion nette blanc cassé mat `#ECEEF2` / encre `#111216` (zéro couleur néon).
- **Typographie :** sans-serif géométrique + monospace tabulaire (`tabular-nums`) pour toutes les résolutions, fréquences, échelles et coordonnées.

### Chorégraphie pilotée au scroll (`progress` de `0` à `1`)
- **En haut (`progress = 0` — Scène d'ensemble) :**
  - Pilule flottante de profils en haut (indicateur glissant animé, bouton `+` discret pour sauvegarder **l'état du brouillon affiché à l'écran** en nouveau profil, gestion/suppression).
  - Les écrans détectés flottent au centre à proportions réelles (`16:9` vs `21:9`) avec parallaxe 3D subtil au survol. Cliquer un écran le sélectionne.
  - En bas : dock flottant compact (4 modes avec indicateur glissant + `Appliquer`), bouton contextuel `Inverser gauche ↔ droite` en mode `Étendre`, et invitation discrète `Défiler pour régler ↓`.
  - **Modèle brouillon + `Appliquer` (validé) :** cliquer un mode (`PC seul`, `Étendre`, `Miroir`, `Externe seul`) ou un profil dans la pilule met immédiatement à jour la prévisualisation (brouillon) sans flasher les vrais écrans ; le clic sur `Appliquer` exécute la configuration en direct avec la sécurité 15 s.
- **En scrollant vers le bas (`progress → 1` — Mode Réglages) :**
  - Les écrans remontent fluidement s'épingler en bandeau fixe en haut de la fenêtre (~36 % de la hauteur), restent cliquables pour changer d'écran édité et **glissables avec aimantation magnétique** en mode `Étendre`.
  - Le dock du bas s'efface vers le bas pendant que le panneau de réglages s'élève dans les ~60 % inférieurs :
    - Sélecteur d'écran rapide (`eDP-1` / `HDMI-A-1` / ...), bascule `Aperçu bureau / Fond pur`, interrupteur `Actif / Coupé`.
    - **Résolution** (filtrée depuis `availableModes`, dédoublonnée, survol = aperçu en direct du cadrage/tiling).
    - **Fréquence** (filtrée selon la résolution choisie ; boutons de sélection propres uniquement, sans barre de cadence animée).
    - **Échelle** (`1.00×`, `1.25×`, `1.50×`, `2.00×` selon valeurs propres Hyprland ; survol = redimensionnement live de la barre et des fenêtres simulées).
    - **Rotation** (`0°`, `90°`, `180°`, `270°` — pivote physiquement le châssis dans le bandeau du haut).
    - Rappel compact des 4 modes + `Réinitialiser` + `Appliquer`.
- **Confirmation 15 s :** au clic sur `Appliquer`, un bandeau sombre monochrome glisse en bas avec une barre de progression linéaire rétrécissant de `15 s` à `0 s` (`Enter` = Conserver, `Esc` = Rétablir). Si aucun choix n'est fait à `0 s`, la configuration précédente est réappliquée automatiquement et `monitors.lua` est restauré.

---

## 6. Architecture technique

### Arborescence cible
```text
/home/ugovds/Documents/Projection/
├── electron/
│   ├── main.ts                # Fenêtre Electron Wayland, protocole sécurisé, cycle de vie
│   ├── preload.ts             # Pont IPC typé strict (window.hyprProject)
│   ├── hyprland/
│   │   ├── client.ts          # hyprctl monitors all -j, hyprctl eval, socket2 listener
│   │   ├── modeEngine.ts      # Logique pure : modes, parsing modes, snap 2D, invariants
│   │   └── luaWriter.ts       # Sérialisation monitors.lua + écriture atomique + snippet hyprland.lua
│   ├── profiles/
│   │   └── store.ts           # Persistence JSON ~/.config/hypr-project/profiles.json
│   └── wallpaper/
│       └── detector.ts        # swww query + fallback + vignette data URI sécurisée
├── src/
│   ├── types/display.ts       # Contrats partagés Main ↔ Renderer
│   ├── lib/mockData.ts        # Données de démo hors Hyprland (tests UI / preview)
│   ├── components/
│   │   ├── StageCanvas.tsx
│   │   ├── DisplayChassis.tsx
│   │   ├── HyprWorkspacePreview.tsx
│   │   ├── FloatingProfileBar.tsx
│   │   ├── ProjectionModeDock.tsx
│   │   ├── SettingsDeck.tsx
│   │   ├── ConfirmRollbackBar.tsx
│   │   └── ProfileManagerModal.tsx
│   ├── App.tsx
│   ├── main.tsx
│   └── index.css
├── tests/                     # Tests unitaires (modeEngine, luaWriter, store, detector) & UI
└── docs/superpowers/specs/
```

### Contrats & invariants clés
1. **Sécurité Electron :** `contextIsolation: true`, `nodeIntegration: false`, aucune exposition directe de `file://` ou de `child_process` au renderer. Le fond d'écran détecté est redimensionné/encodé côté Main (ou servi via un protocole custom en lecture seule limité à l'image courante).
2. **Invariants de `modeEngine.ts` :**
   - Impossible d'émettre un état où **tous** les écrans seraient `disabled = true`.
   - En mode `Miroir`, la sortie miroir ne reçoit **jamais** `disabled = true` (évite le conflit historique de `nwg-displays`). Les sorties externes dupliquent par défaut la dalle interne (`eDP-1`) avec possibilité de changer l'écran source dans le panneau de réglages (en l'absence de `eDP-*`, le premier écran actif sert de source).
   - Avec plus d'un écran externe, `Externe seul` garde actif l'écran externe sélectionné et désactive les autres (qui restent réactivables manuellement).
   - La déduplication des modes (`availableModes`) groupe par `WxH` et expose les fréquences réelles arrondies proprement, triées par fréquence décroissante.
   - Le matching des profils privilégie `description` + `serial` (pour distinguer un Iiyama d'un vidéoprojecteur de fac branchés tous les deux sur `HDMI-A-1`) avec repli sur `name`.
   - **Choix technique (relecteur) :** si un profil est activé alors qu'un écran attendu est débranché, l'app applique le meilleur sous-ensemble disponible en garantissant au moins 1 écran actif, et affiche une notice discrète.
   - **Choix technique (relecteur) :** lors d'un événement hotplug (`.socket2.sock`) pendant l'édition d'un brouillon, les modifications des écrans toujours branchés sont conservées et seule la topologie de la sortie ajoutée/retirée est mise à jour. En cas de débranchement pendant le compte à rebours 15 s, le rollback ne rétablit que les sorties encore connectées (avec au moins 1 écran actif).
   - **Choix technique (relecteur) :** les propriétés avancées `vrr`, `bitdepth` et HDR restent hors périmètre des contrôles v1 (non exposées dans le panneau de réglages et omises de `monitors.lua` pour laisser les valeurs par défaut de Hyprland intactes).
3. **Ordonnancement sûr dans `client.ts` :**
   - Lors d'un changement d'état, appliquer d'abord toutes les sorties à activer/reconfigurer via `hyprctl eval`, attendre la confirmation (pas d'erreur retournée), puis seulement appliquer `disabled = true` sur les sorties à éteindre.
   - En cas d'échec d'une commande `hyprctl`, interrompre et restaurer immédiatement l'instantané précédent.
   - **Choix technique (relecteur) :** si la fenêtre est fermée (`before-quit`) pendant le compte à rebours 15 s avant confirmation, l'instantané live précédent est réappliqué automatiquement avant de quitter (aucun écran noir orphelin possible).
4. **Persistance Lua dans `luaWriter.ts` :**
   - Génère `~/.config/hypr/monitors.lua` par écriture atomique (`monitors.lua.tmp` → `rename`).
   - **Choix technique (relecteur) :** utilise `output = "desc:<description>"` pour les moniteurs externes disposant d'une description non vide (afin qu'un vidéoprojecteur branché sur `HDMI-A-1` n'hérite jamais des règles de l'Iiyama), et le nom de connecteur (`eDP-1`) pour la dalle interne sans `serial`.
   - Inclut systématiquement une règle de secours finale `hl.monitor({ output = "", mode = "preferred", position = "auto", scale = "auto" })` pour éviter qu'un vidéoprojecteur inconnu ne reste éteint.
   - **Choix technique (relecteur) :** au premier clic sur `Conserver` (si `monitors.lua` n'est pas encore chargé), propose d'ajouter de manière idempotente `pcall(dofile, HOME .. "/.config/hypr/monitors.lua")` en fin de `~/.config/hypr/hyprland.lua` (après sauvegarde horodatée `hyprland.lua.backup.<timestamp>`, sans effacer les deux règles `hl.monitor` existantes lignes 1666–1678 qu'il surcharge proprement). En cas de refus utilisateur, l'app fonctionne proprement en mode « session uniquement » (aucune écriture dans `hyprland.lua`).
   - La persistance sur disque n'est effectuée qu'après clic sur `Conserver` ; en cas d'expiration du compte à rebours ou de clic sur `Rétablir`, le fichier sur disque reste intact.
5. **Stratégie de tests :**
   - **Unitaires (Vitest, approche TDD)** : `modeEngine.ts`, `luaWriter.ts`, `profiles/store.ts`, `wallpaper/detector.ts`.
   - **Intégration UI (Vitest + Testing Library)** : navigation au scroll, aperçu au survol, interdiction de couper le dernier écran, compte à rebours 15 s / rollback, CRUD profils.
   - **Validation manuelle finale** sous Hyprland 0.57.2 : test des 4 modes, rebranchement à chaud, confirmation/rollback, vérification syntaxique `hyprctl configerrors` vide.

---

## 7. Décisions laissées au constructeur

- Choix de l'outillage de bundling Electron + Vite (`electron-vite` ou Vite + `tsc`/`esbuild`).
- Paramètres exacts des courbes/ressorts `motion/react` et des seuils d'aimantation magnétique (ex. 24 px logiques).
- Gestion du cas > 2 écrans (disposition en grille fluide dans le bandeau haut et la scène hero).
- Rédaction d'un fichier `.desktop` et d'un script optionnel (non exécuté automatiquement) pour ajouter la règle de fenêtre flottante `1120×740` et le raccourci `SUPER + SHIFT + P`.
