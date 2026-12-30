import type { ReactNode, RefObject } from "react";
import { EDITIONS } from "../../editions/registry";
import type { EditionDisplay, EditionTicket } from "../../editions/types";
import type { ResumePresentation } from "../resumePresentation";
import { PhraseText } from "./PhraseText";

interface IconProps {
  readonly path: string;
  readonly className: string;
  readonly filled?: boolean;
}

const RIGHT_TRIANGLE_PATH = "M8 5l11 7-11 7z";
const ARROW_PATH = "M4 12h15M13 6l6 6-6 6";
const TRASH_PATH = "M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5";

function TicketIcon({ path, className, filled = false }: IconProps): React.JSX.Element {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d={path} fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2.2"
        strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The trip printed on every ticket: from, to, and which way round. */
export function TicketJourney({ ticket }: { ticket: EditionTicket }): React.JSX.Element {
  return (
    <div className="title-ticket__journey">
      <div className="title-ticket__trip">
        <p className="title-ticket__stop"><span>スタート</span> <strong>{ticket.start}</strong></p>
        <TicketIcon className="title-ticket__to" path={RIGHT_TRIANGLE_PATH} filled />
        <p className="title-ticket__stop"><span>ゴール</span> <strong>{ticket.goal}</strong></p>
      </div>
      <p className="title-ticket__course">
        {ticket.line && <span className="title-ticket__course-line">{ticket.line} </span>}
        <span>{ticket.direction} </span>
        <span>{ticket.distance}</span>
      </p>
    </div>
  );
}

/** The printed half of the ticket: logo, the trip, and one or two lines of invitation. */
export function TicketRoute({ display = EDITIONS[0]!.display, headingRef, children }: {
  display?: EditionDisplay;
  /** The goal picker, above the trip it decides. */
  children?: ReactNode;
  headingRef: RefObject<HTMLHeadingElement | null>;
}): React.JSX.Element {
  const { ticket } = display;
  return (
    <div className="title-ticket__route">
      <h1 ref={headingRef} id="game-title" className="title-ticket__title" tabIndex={-1}>
        {display.logoUrl
          ? <img className="title-ticket__logo" src={display.logoUrl} alt={display.title} width={1200} height={300} />
          : display.title}
      </h1>
      {/* A logo already shows the subtitle, so its text is kept for screen readers only. */}
      <p className={display.logoUrl ? "visually-hidden" : "title-ticket__subtitle"}>{display.subtitle}</p>
      {children}
      <TicketJourney ticket={ticket} />
      <p className="title-ticket__invitation">
        {ticket.invitation.map((line) => <span key={line}><PhraseText text={line} /></span>)}
      </p>
    </div>
  );
}

export function ResumeButton({ resume, onClick }: { resume: ResumePresentation; onClick: () => void }): React.JSX.Element {
  return (
    <button type="button" className="button-primary title-ticket__resume" onClick={onClick}>
      <span className="title-ticket__resume-text">
        <span className="title-ticket__resume-title">{resume.title}</span>{" "}
        <span className="title-ticket__resume-detail"><PhraseText text={resume.detail} /></span>
      </span>
      <TicketIcon className="title-ticket__resume-arrow" path={ARROW_PATH} />
    </button>
  );
}

/** Set apart from the play buttons by place, dashed outline, and icon: never by colour alone. */
export function DeleteSaveButton({ onClick }: { onClick: () => void }): React.JSX.Element {
  return (
    <button type="button" className="title-ticket__delete" onClick={onClick}>
      <TicketIcon className="title-ticket__delete-icon" path={TRASH_PATH} />
      セーブを削除
    </button>
  );
}

export function TicketGate({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className="title-ticket__gate">{children}</div>;
}
