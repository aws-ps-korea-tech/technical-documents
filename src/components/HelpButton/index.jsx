import React, {useCallback, useEffect, useId, useRef, useState} from 'react';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import useBaseUrl from '@docusaurus/useBaseUrl';
import styles from './styles.module.css';

const ISSUE_URL =
  'https://github.com/aws-ps-korea-tech/technical-documents/issues/new?template=question.yml';

const LABELS = {
  ko: {
    toggle: '도움말',
    search: '문서에 질문하기',
    contact: '연락하기',
    newTab: '(새 창)',
  },
  en: {
    toggle: 'Help',
    search: 'Search the docs',
    contact: 'Contact us',
    newTab: '(opens in a new tab)',
  },
};

// Floating help menu. It only links to things that already exist on the site
// (the local search box and a GitHub issue form): no external script, no tracking.
export default function HelpButton() {
  const {
    i18n: {currentLocale},
  } = useDocusaurusContext();
  const t = LABELS[currentLocale] ?? LABELS.ko;
  const searchPageUrl = useBaseUrl('/search');
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef(null);
  const toggleRef = useRef(null);
  const firstItemRef = useRef(null);

  const close = useCallback((returnFocus) => {
    setOpen(false);
    if (returnFocus) toggleRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    firstItemRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') close(true);
    };
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) close(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open, close]);

  // Focus the navbar search box when it is visible; otherwise (for example on a
  // narrow screen where it is hidden) go to the search page.
  const openSearch = (event) => {
    const input = document.querySelector('input.navbar__search-input');
    if (input && input.offsetParent !== null) {
      event.preventDefault();
      close(false);
      input.focus();
    }
  };

  return (
    <div className={styles.root} ref={rootRef}>
      {open && (
        <ul id={menuId} className={styles.menu} aria-label={t.toggle}>
          <li>
            <a ref={firstItemRef} className={styles.item} href={searchPageUrl} onClick={openSearch}>
              {t.search}
            </a>
          </li>
          <li>
            <a
              className={styles.item}
              href={ISSUE_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => close(false)}>
              {t.contact}
              <span className={styles.srOnly}> {t.newTab}</span>
            </a>
          </li>
        </ul>
      )}
      <button
        ref={toggleRef}
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={t.toggle}
        onClick={() => setOpen((value) => !value)}>
        <span aria-hidden="true">?</span>
      </button>
    </div>
  );
}
