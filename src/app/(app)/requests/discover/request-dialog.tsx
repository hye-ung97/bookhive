"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useRef, useState, useTransition, type ReactNode } from "react";
import { BookCover } from "@/components/book-cover";
import { BudgetGauge } from "@/components/budget-gauge";
import { Icon } from "@/components/icon";
import { storeSearchUrl } from "@/lib/books/parse-store-url";
import { md, won } from "@/lib/format";
import { requestYes24Book } from "./actions";

export type DialogBook = {
  itemId: number;
  title: string;
  /** "한강 · 창비" */
  byline: string;
  cover: string | null;
  price: number;
  isbn: string | null;
  link: string;
};

export type DialogCycle = {
  id: string;
  label: string;
  deadline: string | null;
  budget: number;
  used: number;
  reserved: number;
  remaining: number;
};

const OpenContext = createContext<(book: DialogBook) => void>(() => {});

/**
 * 뭐 읽지? 카드의 [이 책 요청하기] → 이 확인창 하나를 같이 쓴다. [요청하기]를 누르면 그 자리에서 요청되고
 * 화면 위에 완료 줄이 뜬다 (query는 지금 탭·분야·회차를 지키는 주소 뒷부분)
 */
export function DiscoverRequests({ cycle, query, children }: { cycle: DialogCycle | null; query: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [book, setBook] = useState<DialogBook | null>(null);
  const [price, setPrice] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // 같은 확인창에서 두 번 눌러도(더블클릭·재시도) 한 건만 생기도록
  const idem = useRef("");

  const open = useCallback((b: DialogBook) => {
    setBook(b);
    setPrice(b.price);
    setError(null);
    idem.current = crypto.randomUUID();
    dialog.current?.showModal();
  }, []);

  const submit = () => {
    if (!book || !cycle) return;
    startTransition(async () => {
      const result = await requestYes24Book({ itemId: book.itemId, cycleId: cycle.id, shownPrice: price, idem: idem.current });
      if (result.ok) {
        dialog.current?.close();
        const next = new URLSearchParams(query);
        next.set("ok", result.title);
        router.replace(`/requests/discover?${next}`, { scroll: false });
        return;
      }
      setError(result.message);
      if (result.price) setPrice(result.price);
    });
  };

  const after = cycle ? cycle.remaining - price : 0;
  return (
    <OpenContext value={open}>
      {children}
      <dialog ref={dialog} className="dlg" aria-labelledby="cf-t" onClose={() => setError(null)}>
        {book && cycle && (
          <div className="dlg-body">
            <h2 id="cf-t">이 책을 요청할까요?</h2>
            <div className="cf-book">
              <BookCover src={book.cover} size="M" />
              <span>
                <b className="t">{book.title}</b>
                {book.byline && <span className="m">{book.byline}</span>}
                <a className="link" href={book.link} target="_blank" rel="noopener">yes24에서 보기</a>
              </span>
            </div>
            <dl className="cf-kv">
              <div><dt>회차</dt><dd>{cycle.label}{cycle.deadline && <small>요청 마감 {md(cycle.deadline)}</small>}</dd></div>
              <div><dt>금액</dt><dd>{won(price)}원<small>yes24 판매가</small></dd></div>
              <div>
                <dt>남는 금액</dt>
                <dd className={after < 0 ? "red" : undefined}>
                  {won(cycle.remaining)}원 → <b>{after < 0 ? `${won(-after)}원 넘침` : `${won(after)}원`}</b><small>한도 {won(cycle.budget)}원</small>
                </dd>
              </div>
            </dl>
            <BudgetGauge budget={cycle.budget} used={cycle.used} reserved={cycle.reserved} pending={price} />
            {book.isbn && (
              <p className="hint">
                교보문고에서 사려면 <a className="link" href={storeSearchUrl("kyobo", book.isbn)} target="_blank" rel="noopener">교보문고에서 찾기</a>에서
                링크를 복사해 <Link className="link" href="/requests">책 요청</Link>에 붙여 넣어요.
              </p>
            )}
            {error && <p className="msg msg-err" role="alert"><Icon name="alertc" />{error}</p>}
            <div className="dlg-acts">
              <button className="btn btn-ghost" type="button" onClick={() => dialog.current?.close()}>취소</button>
              <button className="btn btn-primary" type="button" disabled={pending || after < 0} onClick={submit}>
                {pending ? "요청하는 중…" : "요청하기"}
              </button>
            </div>
          </div>
        )}
      </dialog>
    </OpenContext>
  );
}

export function RequestButton({ book }: { book: DialogBook }) {
  const open = useContext(OpenContext);
  return (
    <button className="btn btn-sm btn-primary" type="button" onClick={() => open(book)}>
      이 책 요청하기
    </button>
  );
}
