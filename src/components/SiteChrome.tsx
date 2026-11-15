// Site chrome — a slim header and a data-sources footer shared by every page
// (revenant-hardening Requirement 14.7 adds a wordmark, a link to the GitHub
// repository, and a link to docs/KIRO_USAGE.md; the footer names the public
// data sources the verdicts rest on). Both are static server-safe markup: no
// client hooks, every link keyboard operable with a visible focus ring, and
// all meaning carried in text (Requirement 14.8).

import Link from "next/link";

const REPO_URL = "https://github.com/Abm32/revenant";
const KIRO_USAGE_URL = "https://github.com/Abm32/revenant/blob/main/docs/KIRO_USAGE.md";

const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-risen-green rounded";

/** Slim top bar: wordmark on the left, repo + docs links on the right. */
export function SiteHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-sky-4/60 bg-sky-1/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-8 lg:px-12">
        <Link
          href="/"
          className={`inline-flex items-center gap-2 font-display text-lg font-bold tracking-[0.2em] text-ink ${FOCUS}`}
        >
          <span aria-hidden="true" className="text-ember">
            ✝
          </span>
          REVENANT
        </Link>
        <nav aria-label="Primary" className="flex items-center gap-4 text-sm text-ink-dim">
          <Link
            href="/crypt"
            className={`transition-colors hover:text-ink ${FOCUS}`}
          >
            Crypt
          </Link>
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer noopener"
            className={`inline-flex items-center gap-1.5 transition-colors hover:text-ink ${FOCUS}`}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-4 w-4 fill-current"
            >
              <path d="M12 .5A11.5 11.5 0 0 0 .5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.3-1.69-1.3-1.69-1.06-.72.08-.71.08-.71 1.17.08 1.79 1.2 1.79 1.2 1.04 1.78 2.73 1.27 3.4.97.1-.76.4-1.27.74-1.56-2.56-.29-5.26-1.28-5.26-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11 11 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.43-2.7 5.4-5.27 5.69.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12 11.5 11.5 0 0 0 12 .5Z" />
            </svg>
            GitHub
          </a>
          <a
            href={KIRO_USAGE_URL}
            target="_blank"
            rel="noreferrer noopener"
            className={`transition-colors hover:text-ink ${FOCUS}`}
          >
            Kiro&nbsp;usage
          </a>
        </nav>
      </div>
    </header>
  );
}

/** Footer: states the public data sources every verdict rests on. */
export function SiteFooter() {
  return (
    <footer className="mt-20 border-t border-sky-4/60 bg-sky-1/60">
      <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-8 text-xs text-ink-mute sm:flex-row sm:items-center sm:justify-between sm:px-8 lg:px-12">
        <p>
          Verdicts rest on public data: the{" "}
          <span className="text-ink-dim">npm registry</span> and{" "}
          <span className="text-ink-dim">downloads API</span>,{" "}
          <span className="text-ink-dim">deps.dev</span>, and{" "}
          <span className="text-ink-dim">OSV.dev</span>. Nothing is installed; no
          figure is invented.
        </p>
        <p className="shrink-0">
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer noopener"
            className={`transition-colors hover:text-ink-dim ${FOCUS}`}
          >
            Revenant · Kiroween 2026
          </a>
        </p>
      </div>
    </footer>
  );
}
