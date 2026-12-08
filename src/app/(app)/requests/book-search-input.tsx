"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BookCover } from "@/components/book-cover";
import { Icon } from "@/components/icon";
import { looksLikeUrl, storeSearchUrl } from "@/lib/books/parse-store-url";
import { cardState, normalizeSearchQuery, type BookSearchResponse, type CardState, type SearchBook } from "@/lib/books/yes24-book";
import { boughtBefore, monthShort, othersOf } from "@/lib/club-best";
import { won } from "@/lib/format";

/** 링크가 아닌 글자를 치고 이만큼 멈추면 찾는다 (자동완성 API가 없어 한 글자마다 부르지 않는다) */
const SEARCH_DELAY = 400;

type Result = BookSearchResponse & { term: string };
type Status = "idle" | "loading" | "done" | "error";

/** 목록 줄에서 고를 수 없는 상태 (뭐 읽지? 카드에서 버튼이 잠기는 것과 같다) */
const BLOCKED: ReadonlySet<CardState["kind"]> = new Set(["mine", "over", "over_limit", "off_category"]);

/** 줄 오른쪽 아래 한 줄: 고를 수 없는 까닭 → 지난 회차에 내가 산 책(막지 않음) → 고르면 남는 금액 */
function stateText(state: CardState, price: number, remaining: number | null, had: string | null): { text: string; red?: boolean } | null {
  switch (state.kind) {
    case "mine": return { text: "이미 요청했어요" };
    case "over": return { text: `${won(state.by)}원 비싸요`, red: true };
    case "over_limit": return { text: `한 권 한도 ${won(state.budget)}원 넘음`, red: true };
    case "off_category": return { text: `${state.category} 분야는 요청할 수 없어요`, red: true };
    default:
      if (had) return { text: `내가 샀어요 · ${monthShort(had)}` };
      return state.kind === "ok" && remaining !== null ? { text: `남는 ${won(remaining - price)}원` } : null;
  }
}

/**
 * 책 요청 폼의 링크 칸 (yes24 연결이 있을 때): 링크를 붙이면 지금처럼 링크 조회, 제목·작가·ISBN을 치면 0.4초 뒤
 * yes24에서 찾아 칸 아래에 5권. ↑↓·Enter로도 고른다. 고르면 onPick → 폼이 그 책의 yes24 링크를 붙인 것처럼 채운다.
 * 목록 줄의 상태(이미 요청·남은 금액 초과·한 권 한도·분야 밖)는 뭐 읽지? 카드와 같은 cardState.
 * 동아리 기록도 뭐 읽지? 카드처럼: 나 말고 고른 사람이 있으면 "동아리 N명", 지난 회차에 내가 산 책이면 "내가 샀어요 · 25년 11월" (고를 수는 있다)
 */
export function BookSearchInput({ value, invalid, describedBy, cycleId, cycle, requestedIsbns, autoFocus, onValueChange, onPasteUrl, onPick }: {
  value: string;
  invalid: boolean;
  describedBy: string;
  /** 고른 회차 (그 회차 요청은 "내가 샀어요"에서 뺀다). 아직 안 골랐으면 빈 값 */
  cycleId: string;
  /** 고른 회차의 한도·남은 금액. 회차를 아직 안 골랐거나 참가자가 아니면 null */
  cycle: { budget: number; remaining: number } | null;
  /** 고른 회차에 이미 요청한 책 ISBN */
  requestedIsbns: ReadonlySet<string>;
  autoFocus?: boolean;
  onValueChange: (value: string) => void;
  /** 링크를 붙여넣었을 때: 기다리지 않고 바로 링크 조회 */
  onPasteUrl: (url: string) => void;
  onPick: (book: SearchBook) => void;
}) {
  const [status, setStatus] = useState<Status>("idle");
  const [result, setResult] = useState<Result | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inflight = useRef<AbortController>(undefined);
  const cache = useRef(new Map<string, Result>());

  useEffect(() => () => { clearTimeout(timer.current); inflight.current?.abort(); }, []);

  const term = looksLikeUrl(value) ? "" : normalizeSearchQuery(value);
  const allowed = result?.allowed ? new Set(result.allowed) : null;
  const rows = (result?.items ?? []).map((book) => {
    const state = cardState(book, { cycle, canRequest: true, requestedIsbns, allowedCategories: allowed });
    return { book, state, blocked: BLOCKED.has(state.kind), had: boughtBefore(book.club, cycleId || null) };
  });

  function search(next: string, delay: number) {
    clearTimeout(timer.current);
    inflight.current?.abort();
    if (!next) { setStatus("idle"); setOpen(false); setActive(-1); return; }
    setOpen(true);
    const hit = cache.current.get(next);
    if (hit) { setResult(hit); setStatus("done"); setActive(-1); return; }
    setStatus("loading");
    timer.current = setTimeout(async () => {
      const controller = new AbortController();
      inflight.current = controller;
      try {
        const res = await fetch(`/api/books/search?q=${encodeURIComponent(next)}`, { signal: controller.signal });
        if (!res.ok) throw new Error(`search ${res.status}`);
        const found: Result = { ...((await res.json()) as BookSearchResponse), term: next };
        cache.current.set(next, found);
        setResult(found);
        setStatus("done");
        setActive(-1);
      } catch (e) {
        if ((e as Error).name !== "AbortError") setStatus("error");
      }
    }, delay);
  }

  const change = (v: string) => {
    onValueChange(v);
    search(looksLikeUrl(v) ? "" : normalizeSearchQuery(v), SEARCH_DELAY);
  };

  const pick = (i: number) => {
    const row = rows[i];
    if (!row || row.blocked) return;
    setOpen(false);
    onPick(row.book);
  };

  /** ↑↓는 고를 수 있는 줄만 옮겨 다닌다 */
  const move = (dir: 1 | -1) => {
    if (!rows.length) return;
    let i = active;
    for (let n = 0; n < rows.length; n++) {
      i = (i + dir + rows.length) % rows.length;
      if (!rows[i].blocked) { setActive(i); return; }
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!term) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) { setOpen(true); return; }
      move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter") {
      // 폼을 보내지 않고: 고른 줄이 있으면 그 책, 없으면 기다리지 않고 바로 찾기
      e.preventDefault();
      if (open && active >= 0) pick(active);
      else if (result?.term !== term || status === "error") search(term, 0);
      else setOpen(true);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
    }
  };

  const showList = open && !!term;
  const optionId = (i: number) => `f-url-opt-${i}`;
  const loadingFirst = status === "loading" && (!result || result.term !== term) && !rows.length;

  return (
    <div className="cb">
      <div className="sx-box">
        <Icon name="search" />
        <input
          ref={input}
          className={`input${invalid ? " is-err" : ""}`}
          id="f-url"
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls="f-url-list"
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? optionId(active) : undefined}
          aria-describedby={describedBy}
          autoComplete="off"
          enterKeyHint="search"
          autoFocus={autoFocus}
          placeholder="링크를 붙이거나 제목·작가로 찾기"
          value={value}
          onChange={(e) => change(e.target.value)}
          onPaste={(e) => {
            const v = e.clipboardData.getData("text");
            if (!looksLikeUrl(v)) return; // 제목을 붙여넣으면 치는 것과 같다 (onChange)
            e.preventDefault();
            search("", 0);
            onPasteUrl(v);
          }}
          onKeyDown={onKeyDown}
          onFocus={() => { if (term && result) setOpen(true); }}
          onBlur={() => setOpen(false)}
        />
        {value && (
          <button className="icon-btn" type="button" aria-label="지우기" onMouseDown={(e) => e.preventDefault()}
            onClick={() => { change(""); input.current?.focus(); }}>
            <Icon name="x" />
          </button>
        )}
      </div>

      {showList && (
        // 목록을 누르는 동안 칸이 포커스를 잃어 목록이 닫히지 않도록
        <div className="cb-pop" onMouseDown={(e) => e.preventDefault()}>
          {loadingFirst ? (
            <div className="cb-sk" aria-label="찾는 중">
              {[0, 1, 2].map((i) => (
                <div key={i} className="sk-row"><span className="skel cvk" /><span className="skel w60" /><span className="skel p" /><span className="skel w40" /></div>
              ))}
            </div>
          ) : status === "error" ? (
            <p className="cb-msg" role="status"><b>지금 yes24 검색이 안 돼요</b>잠시 뒤 다시 찾거나, 책 링크를 붙여 주세요.</p>
          ) : result && !rows.length ? (
            <div className="cb-msg" role="status">
              <b>{result.total > 0 ? "찾은 책이 모두 품절·절판이에요" : `‘${result.term}’에 맞는 책이 없어요`}</b>
              <span>띄어쓰기를 바꾸거나 제목·작가 중 하나만 넣어 보세요.</span>
              <span className="acts">
                <a className="link" href={storeSearchUrl("yes24", result.term)} target="_blank" rel="noopener">yes24에서 직접 찾기</a>
                <a className="link" href={storeSearchUrl("kyobo", result.term)} target="_blank" rel="noopener">교보문고에서 찾기</a>
              </span>
            </div>
          ) : result ? (
            <>
              <p className="cb-cap" role="status">
                yes24에서 찾은 책 · 정확도순{status === "loading" ? " · 찾는 중…" : ""}
              </p>
              <ul className="cb-list" id="f-url-list" role="listbox" aria-label="yes24에서 찾은 책">
                {rows.map(({ book, state, blocked, had }, i) => {
                  const note = stateText(state, book.price, cycle?.remaining ?? null, had);
                  return (
                    <li
                      key={book.itemId}
                      id={optionId(i)}
                      role="option"
                      aria-selected={i === active}
                      aria-disabled={blocked || undefined}
                      className={`${i === active ? "is-active" : ""}${blocked ? " is-off" : ""}`.trim() || undefined}
                      onMouseEnter={() => !blocked && setActive(i)}
                      onClick={() => pick(i)}
                    >
                      <BookCover src={book.cover} size="M" />
                      <span className="cb-t">{book.title}</span>
                      <span className="cb-m">
                        {[book.byline, book.year].filter(Boolean).join(" · ")}
                        {book.club && othersOf(book.club) > 0 && <span className="cb-club"> · <Icon name="users" />동아리 {won(book.club.people)}명</span>}
                      </span>
                      <span className="cb-p">{won(book.price)}원</span>
                      {note && <span className={`cb-s${note.red ? " red" : ""}`}>{note.text}</span>}
                    </li>
                  );
                })}
              </ul>
              <div className="cb-foot">
                <span>{won(result.total)}권 중 {rows.length}권 · 교보문고 책은 링크를 붙여 주세요</span>
                <Link className="link" href={`/requests/discover?q=${encodeURIComponent(result.term)}`}>
                  뭐 읽지?에서 모두 보기<Icon name="arrowR" />
                </Link>
              </div>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
