import { ContactLink, LegalLayout, Section } from './LegalLayout';
import { COUNTRY, OWNER } from './owner';

const external = { target: '_blank', rel: 'noopener noreferrer' } as const;

export function TermsPage() {
  return (
    <LegalLayout title="Terms of Service">
      <p>
        These terms apply when you use SnipSpaces, a web editor for GitHub Gists run by {OWNER}, an
        individual in {COUNTRY} (“we”, “us”). By signing in or using SnipSpaces you agree to them.
        If you do not agree, do not use it.
      </p>

      <Section title="The service">
        <p>
          SnipSpaces shows and edits the gists in your own GitHub account. It is free. It is an
          independent project, not made or endorsed by GitHub or Microsoft.
        </p>
      </Section>

      <Section title="Your GitHub account">
        <p>
          You sign in with GitHub and allow SnipSpaces to read and change your gists. Your use of
          GitHub is governed by the{' '}
          <a
            href="https://docs.github.com/en/site-policy/github-terms/github-terms-of-service"
            {...external}
          >
            GitHub Terms of Service
          </a>
          . Keep your account and devices secure; what is done through your sign-in is your
          responsibility. You may use SnipSpaces only if you are allowed to have a GitHub account,
          and if you are under 18 only with a parent’s or guardian’s permission.
        </p>
      </Section>

      <Section title="Your content">
        <p>
          Your gists remain yours. We claim no rights in them and handle them only to provide the
          service, as the <a href="/privacy">Privacy Policy</a> describes.
        </p>
      </Section>

      <Section title="Things to understand before you rely on it">
        <ul>
          <li>
            <strong>Secret gists are not private.</strong> Anyone with the link can read them.
          </li>
          <li>
            Every save adds a revision to a gist’s history. Removed text stays in that history.
          </li>
          <li>
            Unsaved edits exist only in your browser. Signing out or clearing browser data deletes
            them. Keep your own copies of anything important.
          </li>
          <li>Deleting a gist or file changes your GitHub account, and may not be reversible.</li>
          <li>
            The warning about passwords and keys is a help, not a guarantee. It can miss secrets and
            flag harmless text. Checking what you publish is up to you.
          </li>
        </ul>
      </Section>

      <Section title="Acceptable use">
        <p>Do not use SnipSpaces to:</p>
        <ul>
          <li>break the law, or store or share content you have no right to;</li>
          <li>spread malware, phishing pages or spam;</li>
          <li>reach accounts or data that are not yours;</li>
          <li>
            disrupt the service, get around its limits, or use its server as a general proxy or for
            automated traffic.
          </li>
        </ul>
        <p>
          GitHub’s{' '}
          <a
            href="https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies"
            {...external}
          >
            Acceptable Use Policies
          </a>{' '}
          also apply to your gists.
        </p>
      </Section>

      <Section title="Availability and changes">
        <p>
          SnipSpaces depends on GitHub and on its hosting provider, and both set their own limits.
          We may change, pause or end the service, or block use that breaks these terms, at any
          time. You may stop using it at any time.
        </p>
      </Section>

      <Section title="No warranty">
        <p>
          SnipSpaces is provided “as is” and “as available”, without warranties of any kind, to the
          extent the law allows. We do not promise that it will be uninterrupted or free of errors.
        </p>
      </Section>

      <Section title="Limit of liability">
        <p>
          To the extent the law allows, we are not liable for indirect or consequential loss, or for
          loss of data, profit or business, arising from your use of SnipSpaces. Our total liability
          is limited to the amount you paid us to use it, which is nothing, since the service is
          free. Nothing in these terms removes rights that the law does not allow to be removed.
        </p>
      </Section>

      <Section title="Open-source software">
        <p>
          SnipSpaces includes software by others, under their own licences: see{' '}
          <a href="/licenses">Licenses</a>.
        </p>
      </Section>

      <Section title="Governing law">
        <p>
          These terms are governed by the laws of {COUNTRY}, and the courts of {COUNTRY} have
          jurisdiction over disputes about them.
        </p>
      </Section>

      <Section title="Changes and contact">
        <p>
          We may update these terms; the date above shows the latest version, and using SnipSpaces
          afterwards means you accept it. Questions and reports of abuse: <ContactLink />. To report
          the content of a gist, use GitHub’s own reporting, since GitHub hosts it.
        </p>
      </Section>
    </LegalLayout>
  );
}
