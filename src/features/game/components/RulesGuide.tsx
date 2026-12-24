import { useMemo, useRef } from "react";
import { ITEM_TONE_TEXT, itemTone, type ItemTone } from "../itemPresentation";
import type { RulesGuideDetails, RulesGuideItem, RulesGuideModel, RulesSectionId } from "../rulesGuide";
import { ItemIcon } from "./ItemIcon";
import { PhraseText } from "./PhraseText";
import { useCurrentSection } from "./useCurrentSection";

export interface RulesGuideProps {
  model: RulesGuideModel;
  idPrefix: string;
}

const ITEM_ICON_SIZE = 34;
const SHORTCUTS_HEADING = "キーボードショートカット";
const NAV_LABEL = "ルールの目次";
/** One list per tone. The headings name the lists everywhere but are drawn only in the wide layout. */
const ITEM_GROUPS: readonly { readonly tone: ItemTone; readonly heading: string }[] = [
  { tone: "good", heading: "持ち物に入り、選んで使う" },
  { tone: "bad", heading: "拾うと自動で発動" },
];
/** Marks detail that phones drop because another element already conveys it (harmful timing: the items paragraph). */
const PHONE_REDUCED_CLASS = "rules-guide__phone-reduced";

export function rulesSectionDomId(idPrefix: string, sectionId: RulesSectionId): string {
  return `${idPrefix}-${sectionId}`;
}

function headingDomId(idPrefix: string, sectionId: RulesSectionId): string {
  return `${rulesSectionDomId(idPrefix, sectionId)}-heading`;
}

/**
 * Focuses a section heading and scrolls its section into view. Returns false when the section is not under `root`.
 * `openDetails` also unfolds the section, for a player who asked for more about it.
 */
export function focusRulesSection(
  root: ParentNode, idPrefix: string, sectionId: RulesSectionId, openDetails = false,
): boolean {
  const domId = rulesSectionDomId(idPrefix, sectionId);
  const sections = root.querySelectorAll<HTMLElement>("section.rules-guide__section");
  const section = [...sections].find((candidate) => candidate.id === domId);
  const heading = section?.querySelector<HTMLElement>("h2");
  if (!section || !heading) return false;
  const details = section.querySelector("details");
  if (details && openDetails) details.open = true;
  heading.focus({ preventScroll: true });
  section.scrollIntoView({ block: "start" });
  return true;
}

function SectionDetails({ label, paragraphs }: RulesGuideDetails): React.JSX.Element {
  return (
    <details className="rules-guide__details">
      <summary><PhraseText text={label} /></summary>
      {paragraphs.map((paragraph) => <p key={paragraph}><PhraseText text={paragraph} /></p>)}
    </details>
  );
}

function ItemGroup({ heading, headingId, items }: { heading: string; headingId: string; items: readonly RulesGuideItem[] }): React.JSX.Element {
  return (
    <>
      <h3 id={headingId} className="rules-guide__group-heading">{heading}</h3>
      <ul className="rules-guide__items" aria-labelledby={headingId}>
        {items.map((item) => (
          <li key={item.kind} className={`rules-guide__item rules-guide__item--${itemTone(item.kind)}`} data-item-kind={item.kind}>
            <span className="rules-guide__item-icon"><ItemIcon kind={item.kind} size={ITEM_ICON_SIZE} /></span>
            <span className="rules-guide__item-name"><PhraseText text={item.name} /></span>
            <span className="visually-hidden">{ITEM_TONE_TEXT[itemTone(item.kind)]}</span>
            <span className="rules-guide__item-effect"><PhraseText text={item.effect} /></span>
            <span className={`rules-guide__item-timing${itemTone(item.kind) === "bad" ? ` ${PHONE_REDUCED_CLASS}` : ""}`}><PhraseText text={item.timing} /></span>
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * Shared rules body for the title screen and the in-game dialog. The host owns the page title (h1);
 * section headings are h2 and focusable so a host or the section nav can move focus to them. It must be a direct
 * child of the host's scroll container, which the section nav follows.
 */
export function RulesGuide({ model, idPrefix }: RulesGuideProps): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);
  const sectionIds = useMemo(() => model.sections.map((section) => section.id), [model.sections]);
  const { currentId, onFocus } = useCurrentSection(rootRef, sectionIds);
  const shortcutsHeadingId = `${idPrefix}-shortcuts-heading`;

  return (
    <div ref={rootRef} className="rules-guide">
      <nav className={`rules-guide__nav ${PHONE_REDUCED_CLASS}`} aria-label={NAV_LABEL}>
        {model.sections.map((section) => (
          <button
            key={section.id}
            type="button"
            className="rules-guide__nav-button"
            aria-current={section.id === currentId ? "true" : undefined}
            onClick={() => { if (rootRef.current) focusRulesSection(rootRef.current, idPrefix, section.id); }}
          >
            {section.heading}
          </button>
        ))}
      </nav>
      <div className="rules-guide__content" onFocus={onFocus}>
        {model.sections.map((section) => (
          <section
            key={section.id}
            id={rulesSectionDomId(idPrefix, section.id)}
            className="rules-guide__section"
            aria-labelledby={headingDomId(idPrefix, section.id)}
          >
            <h2 id={headingDomId(idPrefix, section.id)} tabIndex={-1}>{section.heading}</h2>
            {section.id === "goal" ? (
              <ol className="rules-guide__summary">
                {section.paragraphs.map((paragraph) => <li key={paragraph}><PhraseText text={paragraph} /></li>)}
              </ol>
            ) : section.paragraphs.map((paragraph) => <p key={paragraph}><PhraseText text={paragraph} /></p>)}
            {section.details && <SectionDetails {...section.details} />}
            {section.id === "items" && model.items.length > 0 ? ITEM_GROUPS.map(({ tone, heading }) => {
              const items = model.items.filter((item) => itemTone(item.kind) === tone);
              return items.length > 0
                ? <ItemGroup key={tone} heading={heading} headingId={`${idPrefix}-items-${tone}-heading`} items={items} />
                : null;
            }) : null}
          </section>
        ))}
        {model.shortcuts.length > 0 ? (
          <aside className="rules-guide__shortcuts" aria-labelledby={shortcutsHeadingId}>
            <h2 id={shortcutsHeadingId}>{SHORTCUTS_HEADING}</h2>
            <ul>
              {model.shortcuts.map((shortcut) => <li key={shortcut}><PhraseText text={shortcut} /></li>)}
            </ul>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
