/**
 * What happens to people's data. Every statement here describes behaviour of the code; change it
 * together with the code (see also CookiesPage).
 */
import { ContactLink, LegalLayout, Section } from './LegalLayout';
import { COUNTRY, OWNER } from './owner';

export function PrivacyPage() {
  return (
    <LegalLayout title="Privacy Policy">
      <p>
        SnipSpaces is a web editor for your GitHub Gists. It is run by {OWNER}, an individual in{' '}
        {COUNTRY} (“we”, “us”). This page says what information SnipSpaces handles, why, and what
        you can do about it.
      </p>

      <Section title="The short version">
        <ul>
          <li>Your gists stay on GitHub. We have no database and keep no copy of them.</li>
          <li>A copy is kept in your own browser, so the app opens quickly.</li>
          <li>No adverts, no analytics, no tracking, and we do not sell your information.</li>
        </ul>
      </Section>

      <Section title="What you give SnipSpaces when you sign in">
        <p>
          You sign in on GitHub. SnipSpaces asks only for the <code>gist</code> permission, which
          lets it read and change your gists, including secret ones. It cannot see your
          repositories, and it never sees your GitHub password.
        </p>
        <p>
          GitHub gives our server an access token, and we read your public profile: username,
          display name and picture. The token and these details are stored in an encrypted cookie in
          your browser that scripts on the page cannot read. Our server uses the token to talk to
          GitHub for you and does not store it.
        </p>
      </Section>

      <Section title="Your gists">
        <p>
          When the app loads or saves a gist, its content travels through our server between your
          browser and GitHub. It is not stored there and not written to logs.
        </p>
        <p>
          Your browser keeps your gists (secret ones too), unsaved edits, the history you opened,
          open tabs and settings. Search, the secret warning and the Markdown preview all run inside
          your browser. Anyone who can use your browser profile can read this cache, so sign out on
          a shared computer.
        </p>
      </Section>

      <Section title="The contact form">
        <p>
          If you write to us through the <a href="/contact">Contact page</a>, we receive your name,
          email address, subject and message, and use them only to answer you. Our server passes
          them to <strong>Resend</strong>, which delivers them as an email to our mailbox at
          Google’s Gmail. We keep no database of messages; they stay in that mailbox, and Resend
          keeps a record of the emails it sent for a limited time. See the{' '}
          <a
            href="https://resend.com/legal/privacy-policy"
            target="_blank"
            rel="noopener noreferrer"
          >
            Resend Privacy Policy
          </a>
          .
        </p>
      </Section>

      <Section title="Server records">
        <p>
          For each request our server writes down the method, the address path (which can contain a
          gist’s ID), the result code and how long it took. When you sign in or out it also notes
          your GitHub username. These records never contain tokens, cookies, file contents or the
          query part of an address. We use them to fix faults and stop abuse. They are kept by our
          hosting provider for no longer than 7 days.
        </p>
        <p>
          Your IP address is used for a moment to limit floods of requests; we do not record it.
        </p>
      </Section>

      <Section title="Other companies involved">
        <ul>
          <li>
            <strong>GitHub</strong> stores your gists and handles sign-in. Your browser also loads
            profile pictures directly from GitHub. See the{' '}
            <a
              href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement"
              target="_blank"
              rel="noopener noreferrer"
            >
              GitHub General Privacy Statement
            </a>
            .
          </li>
          <li>
            <strong>Cloudflare</strong> hosts SnipSpaces. To deliver and protect the site it
            processes your IP address and details of each request, and may do so outside your
            country. See the{' '}
            <a
              href="https://www.cloudflare.com/privacypolicy/"
              target="_blank"
              rel="noopener noreferrer"
            >
              Cloudflare Privacy Policy
            </a>
            .
          </li>
          <li>
            <strong>Resend</strong> and <strong>Google (Gmail)</strong> receive what you send
            through the contact form, and nothing else: see “The contact form” above.
          </li>
        </ul>
        <p>
          We share information with no one else, unless the law requires it. A link in your gists
          opens only when you click it.
        </p>
      </Section>

      <Section title="Images in Markdown">
        <p>
          The Markdown preview loads images that GitHub hosts (including ones you attached on
          GitHub) directly into your browser, so GitHub and its storage provider receive your IP
          address, as when you view the gist on GitHub. An image from any other site loads only when
          you click it, and that site then receives your IP address. We do not tell the site which
          page you are on.
        </p>
      </Section>

      <Section title="Cookies and browser storage">
        <p>
          Only what SnipSpaces needs to work: see the <a href="/cookies">Cookies page</a>.
        </p>
      </Section>

      <Section title="Your choices">
        <ul>
          <li>
            <strong>Sign Out</strong> removes the sign-in cookie and the cached copy of your gists
            from this browser.
          </li>
          <li>
            <strong>Sign Out and Revoke Access</strong> also withdraws SnipSpaces’ permission at
            GitHub. You can do that any time in GitHub under Settings → Applications.
          </li>
          <li>Clearing this site’s data in your browser removes everything kept there.</li>
          <li>
            Your gists are on GitHub: see, change, export or delete them there or in SnipSpaces.
          </li>
        </ul>
      </Section>

      <Section title="Your rights and complaints">
        <p>
          You may ask what information about you we hold, ask us to correct or delete it, or raise a
          complaint, including under the Digital Personal Data Protection Act, 2023 if you are in
          India. Write to {OWNER}, who handles privacy complaints, at <ContactLink />. We will reply
          as soon as we reasonably can.
        </p>
      </Section>

      <Section title="Children">
        <p>
          SnipSpaces is not aimed at children. You must be old enough to have a GitHub account, and
          if you are under 18 use it only with a parent’s or guardian’s permission.
        </p>
      </Section>

      <Section title="Security">
        <p>
          The site uses HTTPS, keeps the token where page scripts cannot read it, and blocks
          third-party scripts. No system is perfectly secure. Remember that GitHub’s “secret” gists
          are not private: anyone with the link can read them.
        </p>
      </Section>

      <Section title="Changes">
        <p>
          If this policy changes, this page shows the new date. Read it again now and then,
          especially after a new feature.
        </p>
      </Section>
    </LegalLayout>
  );
}
