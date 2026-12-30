# MongoDB Atlas & Vector Search Setup Guide

RepoMind uses **MongoDB Atlas** as its primary database and **MongoDB Atlas Vector Search** (`$vectorSearch`) for semantic code retrieval.

> **Important:** Atlas Vector Search indexes are NOT created automatically by Mongoose schemas. You must create the index in MongoDB Atlas (or via the Atlas CLI/API) once the target database and `codechunks` collection exist.

---

## 1. Prerequisites

1. A MongoDB Atlas cluster (M0 Free Tier or higher).
2. A database user with `readWrite` permissions on the `repomind` database.
3. Network Access configured (allow your local development IP or deployment IPs).
4. Connection string placed in `server/.env` as `MONGODB_URI`:
   ```env
   MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/repomind?retryWrites=true&w=majority
   MONGODB_VECTOR_INDEX_NAME=vector_index
   ```

---

## 2. Vector Search Index Definition

Create a Vector Search index named `vector_index` on the `codechunks` collection in the `repomind` database.

The `numDimensions` value **must match** `EMBEDDING_DIMENSIONS` in your backend environment configuration:
- OpenAI `text-embedding-3-small`: `1536` (default)
- OpenAI `text-embedding-3-large`: `3072`

```json
{
  "fields": [
    {
      "type": "vector",
      "path": "embedding",
      "numDimensions": 1536,
      "similarity": "cosine"
    },
    {
      "type": "filter",
      "path": "workspaceId"
    },
    {
      "type": "filter",
      "path": "repositoryId"
    },
    {
      "type": "filter",
      "path": "branch"
    },
    {
      "type": "filter",
      "path": "language"
    }
  ]
}
```

### Why the `filter` fields are mandatory
Every semantic code query in RepoMind pre-filters by `workspaceId` and `repositoryId` inside `$vectorSearch` to guarantee strict workspace tenant isolation at the index scan level.

---

## 3. Creating the Index in MongoDB Atlas UI

1. Open your cluster in **MongoDB Atlas** -> **Atlas Search** -> **Create Search Index**.
2. Choose **Atlas Vector Search** -> **JSON Editor** -> **Next**.
3. Select database **`repomind`** and collection **`codechunks`** (create the empty collection first via Atlas Data Explorer if it does not exist yet).
4. Set Index Name to **`vector_index`**.
5. Paste the JSON definition above and click **Create Search Index**.
6. Wait until the index status changes from `Pending` / `Building` to **`Active` (`READY`)**.

---

## 4. Verifying the Vector Search Index

You can verify the index status in Atlas UI or using `mongosh` connected to your Atlas cluster:

```javascript
use repomind;
db.codechunks.getSearchIndexes("vector_index");
```

Expected output includes:
- `"name": "vector_index"`
- `"type": "vectorSearch"`
- `"status": "READY"`
- `"queryable": true`

You can also verify basic Atlas connectivity from RepoMind by checking the backend readiness endpoint:
```powershell
Invoke-RestMethod -Uri "http://localhost:5000/api/v1/health"
```
Confirm `dependencies.mongodb.status` is `"connected"`.
