# Deploy Linguora AI Firestore security rules

The web app is hosted on Vercel, but Firestore security rules are deployed to Firebase separately. A Vercel redeploy does **not** publish changes to `firestore.rules`.

## Deploy the repository rules

1. Install Node.js on your computer.
2. Open a terminal in the project folder.
3. Run:

```bash
npx firebase-tools login
npx firebase-tools deploy --only firestore:rules --project neural-mix-fsmzh
```

4. Confirm the CLI reports that the Firestore rules were released successfully.
5. Reload Linguora AI and complete one short speaking challenge. Check that the daily progress log saves.

The repository's `firebase.json` targets the named Firestore database configured by this app. Do not replace the rules with public `allow read, write: if true` rules; that would expose learner progress.

## If the daily log still reports PERMISSION_DENIED

- Confirm you deployed rules to the same Firebase project and named database used by the app.
- In Firebase Console, open Firestore Database → Rules and verify the published rules match the repository's `firestore.rules`.
- Confirm the signed-in Google account is email-verified.
- Check the browser console for the exact failing operation. The app's profile document must exist before a daily log can be created.
