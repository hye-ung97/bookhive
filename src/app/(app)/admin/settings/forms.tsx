"use client";

import { useActionState, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/icon";
import { SlackPreview } from "@/components/slack-preview";
import { useViewOnly, ViewOnlyFieldset } from "@/components/view-only";
import { md } from "@/lib/format";
import { hasBlank, MAX_PHOTO_DATES, monthlyNoticeText } from "@/lib/notice-text";
import type { CycleStatus } from "@/lib/types";
import { createCycle, sendMonthlyNotice, sendReminderNow, setCycleStatus, updateDeadlines, type ActionState } from "./actions";

/** [지금 보내기] (한 번 더 확인) */
export function SendReminderNow({ cycleId, count, alreadyToday }: { cycleId: string; count: number; alreadyToday: boolean }) {
  const viewOnly = useViewOnly();
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState<ActionState, FormData>(async (prev, fd) => {
    const result = await sendReminderNow(prev, fd);
    dialog.current?.close();
    return result;
  }, null);
  return (
    <div className="row-gap">
      <button className="btn btn-sm" type="button" disabled={viewOnly} onClick={() => dialog.current?.showModal()}>
        <Icon name="hash" />지금 보내기
      </button>
      <Result state={state} />
      <dialog ref={dialog} className="dlg" aria-labelledby="rm-t">
        <form action={action} className="dlg-body">
          <h2 id="rm-t">미제출 {count}명에게 지금 보낼까요?</h2>
          <p className="muted">동아리 채널에 위 메시지를 올려요.{alreadyToday ? " 오늘 자동 알림이 이미 나가서 두 번 받게 돼요." : ""}</p>
          <input type="hidden" name="cycleId" value={cycleId} />
          <div className="dlg-acts">
            <button className="btn btn-ghost" type="button" onClick={() => dialog.current?.close()}>취소</button>
            <button className="btn btn-primary" type="submit" disabled={pending}>{pending ? "보내는 중…" : "지금 보내기"}</button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

/** 마지막으로 보낸 활동 안내 공지 (알림 기록). at: "12/2(수) 오전 9:11", status skipped: Slack 미설정이라 기록만 */
export type SentNotice = { message: string; at: string; status: "sent" | "skipped" };

/**
 * 활동 안내 공지 칸. 사진 촬영일만 고르면 나머지 날짜는 회차에서 채운 문구를 미리보기로 보여 주고, "문구 수정" 탭에서 그대로 고칠 수 있다.
 * 고치면 날짜 칸은 잠긴다(날짜로 문구를 다시 만들면 고친 내용이 날아가서). 보낸 뒤엔 보낸 문구 그대로, [다시 보내기]는 그 문구로 다시 쓰기.
 * canSend: 요청 받는 중인 회차. 아니면 보낸 기록만 보여 준다
 */
export function MonthlyNotice({ cycleId, label, month, requestDeadline, prevJournal, sent, canSend, dryRun }: {
  cycleId: string;
  /** "2027년 1월 회차" */
  label: string;
  month: string;
  requestDeadline: string | null;
  /** 📝 칸에 넣을 바로 전 달 회차의 일지 마감일 (label: "12월 회차") */
  prevJournal: { month: string; deadline: string; label: string } | null;
  sent: SentNotice | null;
  canSend: boolean;
  dryRun: boolean;
}) {
  const viewOnly = useViewOnly();
  const dialog = useRef<HTMLDialogElement>(null);
  const resetDialog = useRef<HTMLDialogElement>(null);
  const [composing, setComposing] = useState(!sent);
  const [dates, setDates] = useState<string[]>(["", ""]);
  const [edited, setEdited] = useState<string | null>(null); // null: 날짜로 만든 문구를 그대로
  const [tab, setTab] = useState<"preview" | "edit">("preview");
  const restart = (next: { composing: boolean; edited: string | null }) => {
    setComposing(next.composing);
    setEdited(next.edited);
    setDates(["", ""]);
    setTab("preview");
  };
  const [state, action, pending] = useActionState<ActionState, FormData>(async (prev, fd) => {
    const result = await sendMonthlyNotice(prev, fd);
    dialog.current?.close();
    if (result?.ok) restart({ composing: false, edited: null });
    return result;
  }, null);

  if (!composing && sent) {
    return (
      <>
        <Result state={state} />
        <div className="remind">
          <div className="remind-head">
            <b className="row-gap">{label} 활동 안내 <span className={`mark ${sent.status === "sent" ? "ok" : "off"}`}>{sent.status === "sent" ? "보냄" : "기록만"}</span></b>
            <span>{sent.at} · {sent.status === "sent" ? "동아리 채널" : "Slack 미설정이라 보내지 않음"}</span>
          </div>
          <div className="remind-body mn-body">
            <div>
              <div className="field">
                <span className="label">보낸 곳</span>
                <div className="mn-sent tnum"><span>{sent.at}</span><span>동아리 채널 · <b>@channel</b></span></div>
              </div>
              <p className="hint">
                보낸 뒤 마감일을 바꿔도 이미 보낸 공지는 그대로예요.{canSend && <> 다시 알려야 하면 <b>다시 보내기</b>로 고쳐서 한 번 더 올려요.</>}
              </p>
            </div>
            <div>
              <p className="hint">보낸 메시지</p>
              <SlackPreview text={sent.message} at={sent.at} />
            </div>
          </div>
          {canSend && (
            <div className="mn-foot">
              <div className="mn-foot-msg"><p className="hint">다시 보내면 보낸 문구로 다시 쓰기 시작해요. 모두 알림을 한 번 더 받아요.</p></div>
              <span className="row-gap">
                <button className="btn btn-sm" type="button" disabled={viewOnly} onClick={() => restart({ composing: true, edited: sent.message })}>
                  <Icon name="history" />다시 보내기
                </button>
              </span>
            </div>
          )}
        </div>
      </>
    );
  }

  const generated = monthlyNoticeText({ month, photoDates: dates, requestDeadline, prevJournal });
  const message = edited ?? generated;
  const locked = edited !== null;
  const picked = [...new Set(dates.filter(Boolean))].sort();
  // 보내기를 막는 이유. 고치기 전엔 날짜 칸 기준, 고친 뒤엔 문구에 남은 빈자리 기준
  const problem = !message.trim() ? "보낼 문구가 비어 있어요."
    : locked ? (hasBlank(message) ? "빨간 점선 자리를 채워 주세요." : null)
    : !picked.length ? "사진 촬영일을 하나 이상 골라 주세요."
    : !requestDeadline ? "위 회차 설정에서 구매 요청 마감일을 먼저 정해 주세요."
    : null;
  const askReset = () => (edited === generated ? setEdited(null) : resetDialog.current?.showModal());
  const setDate = (i: number, v: string) => setDates((ds) => ds.map((d, j) => (j === i ? v : d)));

  return (
    <>
      <Result state={state} />
      <ViewOnlyFieldset>
        <div className="remind">
          <div className="remind-head">
            <b className="row-gap">{label} 활동 안내{locked && <span className="mn-tag">직접 고침</span>}</b>
            <span>
              {locked ? <button className="link" type="button" onClick={askReset}>처음 문구로</button> : sent ? `${sent.at}에 보냈어요` : "아직 안 보냈어요"}
            </span>
          </div>
          <div className="remind-body mn-body">
            <div>
              <div className="field">
                <span className="label">사진 촬영일 <small>촬영 인비 보낼 날짜</small></span>
                <div className="mn-dates">
                  {dates.map((d, i) => (
                    <div key={i} className="mn-date">
                      <input className="input" type="date" value={d} aria-label={`사진 촬영일 ${i + 1}`} disabled={locked} onChange={(e) => setDate(i, e.target.value)} />
                      {dates.length > 1 && (
                        <button className="btn btn-sm btn-ghost" type="button" disabled={locked} aria-label={`사진 촬영일 ${i + 1} 빼기`} title="빼기"
                          onClick={() => setDates((ds) => ds.filter((_, j) => j !== i))}>
                          <Icon name="x" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {!locked && dates.length < MAX_PHOTO_DATES && (
                  <button className="link mn-add" type="button" onClick={() => setDates((ds) => [...ds, ""])}><Icon name="plus" />날짜 추가</button>
                )}
              </div>
              <div className="field">
                <span className="label">자동으로 들어가요</span>
                <div className="mn-fixed">
                  <div className="fixed-val tnum">
                    {requestDeadline ? md(requestDeadline) : "정하지 않음"}
                    <small>📚 책 요청 마감 · 이 회차 구매 요청 마감일</small>
                  </div>
                  <div className="fixed-val tnum">
                    {prevJournal ? md(prevJournal.deadline) : "빠져요"}
                    <small>{prevJournal ? `📝 일지 제출 기한 · ${prevJournal.label} 일지 마감일` : "📝 지난 회차 일지 · 마감일이 없거나 지났어요"}</small>
                  </div>
                </div>
                <p className="hint">마감일은 위 회차 설정에서 바꿔요. 저장하면 문구에도 바로 들어가요.</p>
              </div>
              {locked && (
                <p className="note">
                  <Icon name="info" />
                  <span>문구를 직접 고쳐서 날짜 칸은 잠겼어요. 날짜를 바꾸려면 문구에서 고치거나 <button className="link" type="button" onClick={askReset}>처음 문구로</button> 다시 만들어요.</span>
                </p>
              )}
            </div>
            <div>
              <div className="mn-ph">
                <p className="hint">{tab === "edit" ? "보낼 메시지 · Slack 서식 그대로" : "보낼 메시지"}</p>
                <span className="mn-tabs" role="group" aria-label="보낼 메시지 보기">
                  <button type="button" aria-pressed={tab === "preview"} onClick={() => setTab("preview")}>미리보기</button>
                  <button type="button" aria-pressed={tab === "edit"} onClick={() => setTab("edit")}><Icon name="pen" />문구 수정</button>
                </span>
              </div>
              {tab === "edit" ? (
                <>
                  <textarea className="textarea mn-text" aria-label="보낼 메시지" value={message} onChange={(e) => setEdited(e.target.value)} />
                  <p className="hint mn-codes"><code>*굵게*</code> <code>_기울임_</code> <code>`날짜`</code> · <b>@channel</b>은 보낼 때 채널 멘션으로 바뀌어요.</p>
                </>
              ) : (
                <SlackPreview text={message} />
              )}
            </div>
          </div>
          <div className="mn-foot">
            <div className="mn-foot-msg">
              {problem && <p className="msg msg-err"><Icon name="alertc" />{problem}</p>}
              <p className="hint">동아리 채널 모두에게 알림이 가요. 봇이 보낸 메시지는 Slack에서 고칠 수 없으니 미리보기를 꼭 확인해 주세요.</p>
            </div>
            <span className="row-gap">
              {sent && <button className="btn btn-ghost" type="button" onClick={() => restart({ composing: false, edited: null })}>취소</button>}
              <button className="btn btn-primary" type="button" disabled={!!problem} onClick={() => dialog.current?.showModal()}>
                <Icon name="hash" />Slack에 보내기
              </button>
            </span>
          </div>
        </div>
      </ViewOnlyFieldset>

      <dialog ref={dialog} className="dlg" aria-labelledby={`mn-t-${cycleId}`}>
        <form action={action} className="dlg-body">
          <h2 id={`mn-t-${cycleId}`}>{label} 활동 안내를 {sent ? "다시 " : ""}보낼까요?</h2>
          {sent && <p className="muted">{sent.at}에 이미 보냈어요. 다시 보내면 모두 알림을 한 번 더 받아요.</p>}
          <p className="muted">
            {dryRun
              ? "Slack 봇이 아직 설정되지 않아 실제로 보내지 않고 기록만 남겨요."
              : <>동아리 채널에 <b>@channel</b>로 올려서 채널에 있는 모두에게 알림이 가요. 시끌북적 봇 이름으로 올라가서, 보낸 뒤엔 Slack에서 고칠 수 없어요.</>}
          </p>
          {locked ? (
            <p className="note"><Icon name="pen" />직접 고친 문구로 보내요. 미리보기 그대로 나가요.</p>
          ) : (
            <ul className="dlg-list tnum">
              <li>📸 사진 촬영 · <b>{picked.map(md).join(", ")}</b></li>
              {requestDeadline && <li>📚 책 요청 마감 · <b>{md(requestDeadline)}</b></li>}
              {prevJournal && <li>📝 {prevJournal.label} 일지 기한 · <b>{md(prevJournal.deadline)}</b></li>}
            </ul>
          )}
          <input type="hidden" name="cycleId" value={cycleId} />
          <input type="hidden" name="message" value={message} />
          <div className="dlg-acts">
            <button className="btn btn-ghost" type="button" onClick={() => dialog.current?.close()}>취소</button>
            <button className="btn btn-primary" type="submit" disabled={pending}>
              {pending ? "보내는 중…" : dryRun ? "기록만 남기기" : sent ? "다시 보내기" : "보내기"}
            </button>
          </div>
        </form>
      </dialog>

      <dialog ref={resetDialog} className="dlg" aria-labelledby={`mn-r-${cycleId}`}>
        <div className="dlg-body">
          <h2 id={`mn-r-${cycleId}`}>처음 문구로 되돌릴까요?</h2>
          <p className="muted">직접 고친 내용은 사라지고, 지금 고른 사진 촬영일과 회차 마감일로 문구를 다시 만들어요.</p>
          <div className="dlg-acts">
            <button className="btn btn-ghost" type="button" onClick={() => resetDialog.current?.close()}>취소</button>
            <button className="btn btn-primary" type="button" onClick={() => { setEdited(null); resetDialog.current?.close(); }}>처음 문구로</button>
          </div>
        </div>
      </dialog>
    </>
  );
}

function Result({ state }: { state: ActionState }) {
  if (!state) return null;
  return (
    <p className={`msg ${state.ok ? "msg-ok" : "msg-err"}`} role="status">
      <Icon name={state.ok ? "checkc" : "alertc"} />
      {state.message}
    </p>
  );
}

type Transition = { to: CycleStatus; button: string; title: string; effect: string; warnings: string[]; primary: boolean };

/** 단계 넘기기·되돌리기. 누르면 확인창(<dialog>)에서 효과와 남은 일을 보여주고 확정. 다음 단계 버튼은 오른쪽 끝 */
export function StatusControl({ cycleId, transitions }: { cycleId: string; transitions: Transition[] }) {
  const ordered = [...transitions].sort((a, b) => Number(a.primary) - Number(b.primary));
  return (
    <div className="row-gap set-steps">
      {ordered.map((t) => (
        <TransitionButton key={t.to} cycleId={cycleId} t={t} />
      ))}
    </div>
  );
}

function TransitionButton({ cycleId, t }: { cycleId: string; t: Transition }) {
  const viewOnly = useViewOnly();
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState<ActionState, FormData>(async (prev, fd) => {
    const result = await setCycleStatus(prev, fd);
    if (result?.ok) dialog.current?.close();
    return result;
  }, null);

  return (
    <>
      <button className={`btn ${t.primary ? "btn-primary" : "btn-ghost"}`} type="button" disabled={viewOnly} onClick={() => dialog.current?.showModal()}>
        {t.button}
        {t.primary && <Icon name="arrowR" />}
      </button>
      <dialog ref={dialog} className="dlg" aria-labelledby={`dlg-${t.to}`}>
        <form action={action} className="dlg-body">
          <h2 id={`dlg-${t.to}`}>{t.title}</h2>
          <p className="muted">{t.effect}</p>
          {t.warnings.length > 0 && (
            <div className="note note-warn">
              <Icon name="alert" />
              <span>
                남은 일이 있어요
                {t.warnings.map((w) => (
                  <span key={w} style={{ display: "block" }}>· {w}</span>
                ))}
              </span>
            </div>
          )}
          <Result state={state} />
          <input type="hidden" name="cycleId" value={cycleId} />
          <input type="hidden" name="status" value={t.to} />
          <div className="dlg-acts">
            <button className="btn btn-ghost" type="button" onClick={() => dialog.current?.close()}>
              취소
            </button>
            <button className="btn btn-primary" type="submit" disabled={pending}>
              {pending ? "처리하는 중…" : t.button}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

/** 마감일 두 칸 + children(1인 한도·참가자 같은 고정 값)을 한 줄 4칸으로 */
export function DeadlinesForm({ cycleId, request, journal, disabled, children }: {
  cycleId: string;
  request: string | null;
  journal: string | null;
  disabled: boolean;
  children?: ReactNode;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(updateDeadlines, null);
  return (
    <form action={action} className="block">
      <input type="hidden" name="cycleId" value={cycleId} />
      <ViewOnlyFieldset>
        <div className="set-kv">
          <div className="field">
            <label className="label" htmlFor="d-req">구매 요청 마감일</label>
            <input className="input" id="d-req" name="requestDeadline" type="date" defaultValue={request ?? ""} disabled={disabled} />
          </div>
          <div className="field">
            <label className="label" htmlFor="d-jrn">일지 마감일</label>
            <input className="input" id="d-jrn" name="journalDeadline" type="date" defaultValue={journal ?? ""} disabled={disabled} />
          </div>
          {children}
        </div>
        {!disabled && (
          <div className="row-gap set-save">
            <button className="btn" type="submit" disabled={pending}>{pending ? "저장하는 중…" : "마감일 저장"}</button>
            <Result state={state} />
          </div>
        )}
      </ViewOnlyFieldset>
    </form>
  );
}

/** 마감일 기본값 (시트 시절부터의 운영 관행): 구매 요청은 읽는 달의 전 달 13일, 일지는 읽는 달 23일 */
const REQUEST_DEADLINE_DAY = 13;
const JOURNAL_DEADLINE_DAY = 23;
const defaultJournalDeadline = (month: string) => (/^\d{4}-\d{2}$/.test(month) ? `${month}-${JOURNAL_DEADLINE_DAY}` : "");
function defaultRequestDeadline(month: string): string {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return "";
  const prev = m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 };
  return `${prev.y}-${String(prev.m).padStart(2, "0")}-${REQUEST_DEADLINE_DAY}`;
}

export function CreateCycleForm({ suggestedMonth, memberCount }: { suggestedMonth: string; memberCount: number }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(createCycle, null);
  const [month, setMonth] = useState(suggestedMonth);
  const [requestDeadline, setRequestDeadline] = useState<string | null>(null); // 직접 고치기 전엔 달에 맞춰 따라감
  const [journalDeadline, setJournalDeadline] = useState<string | null>(null);
  return (
    <form action={action} className="block">
      <ViewOnlyFieldset>
        <div className="set-new">
          <div className="field">
            <label className="label" htmlFor="nc-month">회차 (읽는 달)</label>
            <input className="input" id="nc-month" name="month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} required />
          </div>
          <div className="field">
            <label className="label" htmlFor="nc-req">구매 요청 마감일</label>
            <input className="input" id="nc-req" name="requestDeadline" type="date" value={requestDeadline ?? defaultRequestDeadline(month)} onChange={(e) => setRequestDeadline(e.target.value)} />
          </div>
          <div className="field">
            <label className="label" htmlFor="nc-jrn">일지 마감일</label>
            <input className="input" id="nc-jrn" name="journalDeadline" type="date" value={journalDeadline ?? defaultJournalDeadline(month)} onChange={(e) => setJournalDeadline(e.target.value)} />
          </div>
        </div>
        <p className="note">
          <Icon name="info" />
          <span>만들면 바로 요청을 받기 시작해요. 활동 멤버 {memberCount}명 전원이 참가자로 들어가고, 1인 한도는 30,000원이에요.</span>
        </p>
        <div className="row-gap set-save">
          <button className="btn btn-primary" type="submit" disabled={pending}>
            <Icon name="plus" />
            {pending ? "만드는 중…" : "회차 만들기"}
          </button>
          <Result state={state} />
        </div>
      </ViewOnlyFieldset>
    </form>
  );
}
