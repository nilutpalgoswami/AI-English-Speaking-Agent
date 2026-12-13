# Deploy Linguora AI Firestore security rules

The web app is hosted on Vercel, but Firestore security rules and composite indexes are deployed to Firebase separately. A Vercel redeploy does **not** publish changes to `firestore.rules` or `firestore.indexes.json`.

## Deploy the repository rules

1. Install Node.js on your computer.
2. Open a terminal in the project folder.
3. Run:

```bash
npx firebase-tools login
npx firebase-tools deploy --only firestore --project neural-mix-fsmzh
```

4. Confirm the CLI reports that the Firestore rules and indexes were released successfully.
5. Reload Linguora AI and test: (a) save a speaking session and daily log, (b) save a correction to Mistake Vault, (c) save a CEFR assessment. The first query to a new composite index may take a short time to become ready.

The repository's `firebase.json` targets the named Firestore database configured by this app. Do not replace the rules with public `allow read, write: if true` rules; that would expose learner progress.

## If the daily log still reports PERMISSION_DENIED

- Confirm you deployed rules to the same Firebase project and named database used by the app.
- In Firebase Console, open Firestore Database → Rules and verify the published rules match the repository's `firestore.rules` and that the indexes in `firestore.indexes.json` have finished building.
- Confirm the signed-in Google account is email-verified.
- Confirm the `users/{uid}` profile document exists. The app creates it at first sign-in; subcollection writes depend on it.
- Confirm the new `mistakes` and `assessments` subcollection rules are deployed before testing those screens.
- Check the browser console for the exact failing operation. The app's profile document must exist before a daily log can be created.
