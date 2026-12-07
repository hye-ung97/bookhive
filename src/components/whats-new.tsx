"use client";

import Link from "next/link";
import { Fragment, useEffect, useRef } from "react";
import { isSeen, NEWS_SEEN_COOKIE, parseSeen, type News, type NewsItem } from "@/lib/whats-new";
import { Icon } from "./icon";

/** '2026-12-07' → '12월 7일' */
const dayLabel = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${m}월 ${d}일`;
};

const GROUPS = [
  { to: "all", label: "모두에게", note: "멤버도 같이 봐요" },
  { to: "staff", label: "운영진에게", note: "운영진·보기 전용만" },
] as const;

function readSeen(): string | undefined {
  const prefix = `${NEWS_SEEN_COOKIE}=`;
  return parseSeen(document.cookie.split("; ").find((c) => c.startsWith(prefix))?.slice(prefix.length));
}

/**
 * 홈에 들어오면 한 번 뜨는 새 기능 확인창 (Doan 캔버스 whats-new 시안 A).
 * 어떻게 닫아도([확인]·항목 링크·Esc) 가장 최근 묶음 id를 1년짜리 쿠키에 남겨 다시 뜨지 않는다.
 * 운영진 항목이 있으면 "모두에게"·"운영진에게"로 나누고, 번호는 창 안에서 이어진다
 */
export function WhatsNew({ latest, older }: { latest: News; older: News[] }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    // 뒤로 가기로 홈에 돌아오면 Next가 지난 화면을 그대로 되살리므로, 이미 닫은 창이 다시 뜨지 않게 쿠키를 한 번 더 본다
    const dialog = ref.current;
    if (!dialog || dialog.open || isSeen(readSeen(), latest.id)) return;
    dialog.showModal();
  }, [latest.id]);

  const markSeen = () => {
    document.cookie = `${NEWS_SEEN_COOKIE}=${latest.id}; path=/; max-age=31536000; samesite=lax`;
  };
  const done = () => {
    markSeen();
    ref.current?.close();
  };

  const grouped = latest.items.some((it) => it.to === "staff");
  const groups = GROUPS.map((g) => ({ ...g, items: latest.items.filter((it) => it.to === g.to) })).filter((g) => g.items.length);
  // 번호는 묶음을 건너 이어진다 (운영진 묶음은 모두 묶음 다음 번호부터)
  const start = (gi: number) => groups.slice(0, gi).reduce((sum, g) => sum + g.items.length, 0);
  const item = (it: NewsItem, no: number) => (
    <li key={it.href}>
      <span className="n">{String(no).padStart(2, "0")}</span>
      <div>
        <h3>{it.title}</h3>
        <p>{it.body}</p>
        <Link className="link wn-go" href={it.href} onClick={done}>
          {it.cta}
          <Icon name="arrowR" />
        </Link>
      </div>
    </li>
  );

  return (
    <dialog ref={ref} className="dlg wn" aria-labelledby="wn-t" onClose={markSeen}>
      <div className="dlg-body">
        <header>
          <p className="wn-eb">새 기능 · {dayLabel(latest.date)}</p>
          <h2 id="wn-t">시끌북적에 새로 생겼어요</h2>
        </header>
        {groups.map((g, gi) => (
          <Fragment key={g.to}>
            {grouped && (
              <p className="wn-grp">
                {g.label}
                <small>{g.note}</small>
              </p>
            )}
            <ol className="wn-list">{g.items.map((it, i) => item(it, start(gi) + i + 1))}</ol>
          </Fragment>
        ))}
        {older.length > 0 && (
          <>
            <p className="wn-grp">지난 소식</p>
            <ul className="wn-older">
              {older.map((o) => (
                <li key={o.id}>
                  <b>{dayLabel(o.date)}</b>
                  {o.items.map((it) => it.title).join(" · ")}
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="wn-foot">
          <span className="hint">이 안내는 한 번만 보여요</span>
          <button className="btn btn-primary" type="button" onClick={done}>
            확인
          </button>
        </div>
      </div>
    </dialog>
  );
}
