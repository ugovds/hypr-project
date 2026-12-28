# HyprProject

Gestionnaire de projection et multi-écrans pour **Hyprland** (configuration Lua), conçu avec Electron, React, TypeScript, Tailwind CSS v4 et Motion.

## Fonctionnalités

- **4 modes de projection** avec prévisualisation *draft-first* et validation explicite (`Appliquer`) :
  - `PC seul`
  - `Étendre` (positionnement par glisser-déposer + inversion gauche/droite)
  - `Miroir` (choix de la source, gestion anti-chevauchement)
  - `Externe seul`
- **Scène interactive pilotée par le scroll** avec aperçu du fond d'écran en direct (`swww`), mode `Aperçu bureau` / `Fond pur` et interface monochrome sombre.
- **Réglages par écran** : résolution, taux de rafraîchissement, échelle, rotation (`0°`, `90°`, `180°`, `270°`), activation/désactivation.
- **Profils enregistrés** (`~/.config/hypr-project/profiles.json`) avec reconnaissance des écrans par `description` + `serial` avant repli sur le nom du connecteur.
- **Sécurité de retour arrière (15 s)** : `Entrée` pour conserver, `Échap` pour rétablir, rollback automatique à expiration ou à la fermeture de la fenêtre.
- **Persistance atomique Lua** dans `~/.config/hypr/monitors.lua` (règles `desc:...` pour les écrans externes, nom de connecteur pour `eDP-*`, règle de repli `output = ""`) et intégration optionnelle idempotente dans `~/.config/hypr/hyprland.lua` avec sauvegarde horodatée.
- **Fiabilité Hyprland** : purge du curseur matériel avant/pendant le mode Miroir, cycle de sortie au retour de miroir pour ré-annoncer `wl_output` (`swww`), resynchronisation du fond d'écran et redémarrage automatique des widgets AGS actifs.
- **Aucun démon permanent** : écoute hotplug `.socket2.sock` uniquement lorsque la fenêtre est ouverte.

## Prérequis

- Linux sous **Wayland** avec **Hyprland** configuré en Lua (`hyprctl eval` et `hl.monitor`)
- **Node.js 20+** et `npm`
- **swww** *(optionnel)* pour la synchronisation et l'aperçu du fond d'écran en direct
- **AGS** *(optionnel)* — redémarré automatiquement après un changement d'écrans s'il est en cours d'exécution

## Démarrage rapide

```bash
npm install
npm run build
./scripts/launch-wayland.sh
```

> Sur Ubuntu 24.04 (restriction AppArmor des user namespaces), `scripts/launch-wayland.sh` ajoute automatiquement `--no-sandbox` si `chrome-sandbox` n'a pas le bit SUID root.

### Scripts disponibles

| Commande | Description |
| --- | --- |
| `npm run dev` | Lance l'application en mode développement |
| `npm run build` | Compile les bundles `main`, `preload` et `renderer` dans `out/` |
| `npm run typecheck` | Vérifie les types TypeScript (`tsc --noEmit`) |
| `npm test` | Exécute la suite de tests Vitest |

## Raccourci `F8` et lanceur d'applications

Un fichier exemple est fourni dans [`scripts/hypr-project.desktop.example`](scripts/hypr-project.desktop.example).

1. **Lanceur `.desktop`** : copiez le fichier vers `~/.local/share/applications/hypr-project.desktop`, remplacez `/path/to/hypr-project` par le chemin du dépôt, puis exécutez `update-desktop-database ~/.local/share/applications`.
2. **Raccourci `F8` et règle flottante dans `~/.config/hypr/hyprland.lua`** :

```lua
hl.bind("F8", hl.dsp.exec_cmd("/path/to/hypr-project/scripts/launch-wayland.sh"), { description = "HyprProject — Gestion des écrans" })

hl.window_rule({
    match = { title = "^(HyprProject)$" },
    float = true,
    center = true,
    size = "1120 740",
})
```
