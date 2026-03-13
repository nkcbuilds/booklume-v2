
# BookLume Client

## Local Setup

1. Copy `client/.env.example` to `client/.env`
2. Fill in the Firebase web app values for your project
3. Make sure Firebase Authentication has these providers enabled:
   - Anonymous
   - Google
   - Email/Password
4. Install dependencies and start Vite

```bash
cd client
npm install
copy .env.example .env
npm run dev
```

The client runs on `http://localhost:3000`.

## Required Environment Variables

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_FASTAPI_URL`

## Notes

- The current guest-first auth flow depends on Firebase Anonymous Authentication being enabled.
- Most book and reader requests go directly to the FastAPI backend.
