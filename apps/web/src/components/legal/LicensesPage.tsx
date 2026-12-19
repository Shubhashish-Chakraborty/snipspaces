/** Credits and the licences of everything shipped, from the list the build writes. */
import { useEffect, useState } from 'react';
import { fetchLicenses, type ThirdPartyPackage } from '@/lib/api/licenses';
import { LegalLayout, Section } from './LegalLayout';

type Load =
  { status: 'loading' } | { status: 'ready'; packages: ThirdPartyPackage[] } | { status: 'error' };

function PackageList() {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    fetchLicenses().then(
      (packages) => {
        if (!cancelled) setLoad({ status: 'ready', packages });
      },
      () => {
        if (!cancelled) setLoad({ status: 'error' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  if (load.status === 'loading') return <p role="status">Loading the list…</p>;
  if (load.status === 'error')
    return <p role="alert">The list could not be loaded. Reload the page to try again.</p>;
  return (
    <ul className="plain">
      {load.packages.map((p) => (
        <li key={p.name}>
          <details>
            <summary>
              {p.name} <span className="text-muted">{p.version}</span> · {p.license}
            </summary>
            {p.homepage !== '' && (
              <p>
                <a href={p.homepage} target="_blank" rel="noopener noreferrer">
                  {p.homepage}
                </a>
              </p>
            )}
            {p.text === '' ? (
              <p>The package ships no licence file; its licence is {p.license}.</p>
            ) : (
              // Long lines scroll; keyboard users must be able to reach them.
              // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
              <pre tabIndex={0}>{p.text}</pre>
            )}
          </details>
        </li>
      ))}
    </ul>
  );
}

export function LicensesPage() {
  return (
    <LegalLayout title="Licenses">
      <p>SnipSpaces is built with open-source software. Thank you to its authors.</p>

      <Section title="Icons">
        <ul>
          <li>
            Interface icons:{' '}
            <a
              href="https://github.com/microsoft/vscode-codicons"
              target="_blank"
              rel="noopener noreferrer"
            >
              Codicons
            </a>{' '}
            © Microsoft Corporation, licensed{' '}
            <a
              href="https://creativecommons.org/licenses/by/4.0/"
              target="_blank"
              rel="noopener noreferrer"
            >
              CC BY 4.0
            </a>
            .
          </li>
          <li>
            File type icons:{' '}
            <a
              href="https://github.com/material-extensions/vscode-material-icon-theme"
              target="_blank"
              rel="noopener noreferrer"
            >
              Material Icon Theme
            </a>
            , MIT licence.
          </li>
        </ul>
        <p>
          Product and language logos used as file icons are trademarks of their owners and only say
          what type a file is.
        </p>
      </Section>

      <Section title="Software">
        <PackageList />
      </Section>
    </LegalLayout>
  );
}
