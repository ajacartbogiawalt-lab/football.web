# Firebase setup

The site uses Firebase Authentication (email/password) and Cloud Firestore. The verified `ajacartbogiawalt@gmail.com` account is the only Admin. From Team management, the Admin can create up to one Team Owner account for each team. A Team Owner can edit only that team's profile and read a limited dashboard projection: the league points table, that team's fixtures, that team's roster without payment fields, and the latest 20 Admin notifications. Admin notifications posted in the Admin dashboard are shared with all Team Owners. Owners cannot change matches, results, payments, or other teams' player details. Firestore rules protect the `teamOwnerDashboards` documents and allow an Owner to read only their assigned team's projection. Each Owner receives a Firebase password setup/reset email.

## One-time Firebase Console setup

1. In project `football-web-site-c75de`, enable **Authentication → Email/Password**.
2. If the Admin account does not exist yet, choose **Create the authorized admin account** on the Admin sign-in page. Creation is restricted to `ajacartbogiawalt@gmail.com`; verify the address using the Firebase email before signing in. If the account already exists, use **Forgot password?** when needed. Admin-created Team Owner accounts use the email entered in Team management and receive a password setup link.
3. Create a Firestore database. No legacy browser data is imported; the initial league state and team profiles are created on the first successful Admin sign-in.
4. In Authentication → Settings → Authorized domains, include the Hosting domain (and `localhost` if testing locally).
5. From the project folder, deploy Firestore rules and Hosting:

   ```powershell
   firebase.cmd login
   firebase.cmd use football-web-site-c75de
   firebase.cmd deploy --only firestore:rules,hosting
   ```

The browser Firebase configuration in `firebase-config.js` is public client configuration, not a service-account key. Firestore security is enforced by `firestore.rules`; do not deploy without these rules. League state is stored in one Firestore document, so keep its size below Firestore's 1 MiB document limit. Firebase quotas and any charges depend on the project's plan and usage.

Password setup/reset and verification emails are sent by Firebase Authentication. Configure the email templates in Firebase Console → Authentication → Templates. If the Admin account is not verified yet, sign in once on the site with its email and password. The site requests a verification email from Firebase and signs out; open the email (check Spam too), click its verification link, then sign in again. Team Owner accounts use only Firebase Auth and Firestore; Cloud Functions are not required.
