# Cockpit — API

API Node.js du cockpit : dossiers de sites, agents IA (webdesign, développeur), mise en ligne GitHub → Vercel. Données dans la base PostgreSQL du cockpit (`COCKPIT_DATABASE_URL`) ; restaurants lus dans la base Yumco (`YUMCO_DATABASE_URL`, lecture seule). REST + événements SSE. Les fichiers (maquettes, sites générés, images) restent dans `data/`.

## Démarrage

Avec Docker : un projet `cockpit` qui lance l'API (`cockpit-server`) et sa base PostgreSQL (`cockpit-db`).

```bash
cp .env.example .env   # puis renseigner les clés
docker compose -f docker-compose.local.yml up -d   # API http://localhost:4000/api, aperçus :4100, base :5434
```

Ensuite, démarre ou arrête le projet depuis Docker Desktop. Le code est monté dans le conteneur, donc l'API se relance à chaque modification. Le conteneur installe les dépendances avec `npm ci` : garde `package-lock.json` à jour. Les tables sont créées au démarrage.

## Production

```bash
npm run build && npm start
```

`src/core/` contient les types et la logique métier. Une copie existe dans le dépôt du frontend : toute modification doit être reportée des deux côtés.
