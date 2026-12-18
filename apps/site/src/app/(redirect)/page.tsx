import { defaultLocale } from '@/i18n/dictionaries';

// Static export has no server redirects: send visitors to the default locale with a meta refresh.
export default function RootRedirect() {
  const target = `/${defaultLocale}/`;
  return (
    <>
      <meta httpEquiv="refresh" content={`0; url=${target}`} />
      <link rel="canonical" href={target} />
      <a href={target}>Skill Lab</a>
    </>
  );
}
