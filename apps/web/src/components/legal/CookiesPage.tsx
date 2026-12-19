/** Keep in step with apps/api/src/auth/session.ts and the stores that use localStorage. */
import { ContactLink, LegalLayout, Section } from './LegalLayout';

export function CookiesPage() {
  return (
    <LegalLayout title="Cookies">
      <p>
        SnipSpaces uses only the cookies and browser storage it needs to work. There are no
        advertising, analytics or tracking cookies, so there is no consent pop-up.
      </p>

      <Section title="Cookies">
        <table>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">What it is for</th>
              <th scope="col">Lasts</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <code>snipspaces_session</code>
              </td>
              <td>Keeps you signed in. Encrypted; page scripts cannot read it.</td>
              <td>30 days, renewed while you use the app</td>
            </tr>
            <tr>
              <td>
                <code>snipspaces_oauth</code>
              </td>
              <td>Protects the sign-in step against forgery. Encrypted.</td>
              <td>10 minutes</td>
            </tr>
          </tbody>
        </table>
        <p>Our hosting provider, Cloudflare, may set a cookie of its own to block abuse.</p>
      </Section>

      <Section title="Browser storage">
        <ul>
          <li>
            <strong>Database (IndexedDB):</strong> your gists, unsaved edits, history, open tabs.
            Signing out deletes it.
          </li>
          <li>
            <strong>Local storage:</strong> your theme, settings and panel sizes (kept after signing
            out), and which folders are open (deleted).
          </li>
        </ul>
      </Section>

      <Section title="Removing them">
        <p>
          Sign out, or clear this site’s data in your browser. Blocking cookies stops sign-in from
          working. Questions: <ContactLink />.
        </p>
      </Section>
    </LegalLayout>
  );
}
