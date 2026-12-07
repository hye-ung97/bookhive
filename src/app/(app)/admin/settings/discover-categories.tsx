"use client";

import { startTransition, useActionState, useState } from "react";
import { Icon } from "@/components/icon";
import { useViewOnly, ViewOnlyFieldset } from "@/components/view-only";
import { saveDiscoverCategories, type ActionState } from "./actions";

/**
 * 뭐 읽지? 추천 분야: yes24 국내도서 분야를 체크해 [저장]. 체크한 분야만 뭐 읽지?에 칩으로 나온다 (yes24 목록 순서).
 * 링크로 붙이는 요청은 분야로 막지 않는다
 */
export function DiscoverCategoriesForm({ all, saved, savedNote }: {
  all: { id: string; name: string }[];
  saved: string[];
  /** "12/7 오후 2:10 김하늘이 저장" */
  savedNote: string | null;
}) {
  const viewOnly = useViewOnly();
  const [picked, setPicked] = useState(() => new Set(saved));
  const [state, action, pending] = useActionState<ActionState, FormData>(saveDiscoverCategories, null);
  const changed = picked.size !== saved.length || saved.some((id) => !picked.has(id));
  // <form action>은 저장 뒤 폼을 처음 값으로 되돌려서(React 19) 체크 칸이 고른 값과 어긋난다. 고른 값으로 직접 보낸다
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const fd = new FormData();
    for (const id of picked) fd.append("cat", id);
    startTransition(() => action(fd));
  };

  return (
    <form onSubmit={submit} className="stack" style={{ gap: 16 }}>
      <ViewOnlyFieldset>
        <div className="cat-grid">
          {all.map((c) => (
            <label key={c.id} className={`cat${picked.has(c.id) ? "" : " is-off"}`}>
              <input
                type="checkbox"
                value={c.id}
                checked={picked.has(c.id)}
                onChange={(e) =>
                  setPicked((prev) => {
                    const next = new Set(prev);
                    if (e.target.checked) next.add(c.id);
                    else next.delete(c.id);
                    return next;
                  })
                }
              />
              {c.name}
            </label>
          ))}
        </div>
      </ViewOnlyFieldset>
      <p className="note">
        <Icon name="info" />
        <span><b>링크로 붙인 책은 분야로 막지 않아요.</b> 멤버가 직접 붙인 링크는 지금처럼 총무가 주문할 때 확인해요.</span>
      </p>
      {state && (
        <p className={`msg ${state.ok ? "msg-ok" : "msg-err"}`} role="status"><Icon name={state.ok ? "checkc" : "alertc"} />{state.message}</p>
      )}
      <div className="cat-foot">
        <span className="hint">{picked.size}개 분야{savedNote ? ` · ${savedNote}` : " · 아직 저장한 적 없어요"}</span>
        <button className="btn btn-primary" type="submit" disabled={viewOnly || pending || !changed}>
          {pending ? "저장하는 중…" : "저장"}
        </button>
      </div>
    </form>
  );
}
