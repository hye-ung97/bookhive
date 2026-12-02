import type { ReactNode } from "react";
import type { ReceiptView } from "@/lib/receipts";
import { Icon } from "./icon";

/**
 * Slack 서식 일부(*굵게*, _기울임_, `코드`)와 "@이름"·"@channel" 멘션 강조. plain에 든 이름은 멘션 없이 굵은 이름으로 (Slack 미연결).
 * ⟦…⟧는 아직 비어 있는 자리 (notice-text의 blank)
 */
function rich(text: string, plain: string[] = []): ReactNode[] {
  return text.split(/(@[가-힣A-Za-z]{2,10}|\*[^*\n]+\*|_[^_\n]+_|`[^`\n]+`|⟦[^⟧\n]*⟧)/).map((p, i) => {
    if (p.startsWith("@")) {
      return plain.includes(p.slice(1)) ? <b key={i} className="slk-plain">{p.slice(1)}</b> : <span key={i} className="mention">{p}</span>;
    }
    if (/^\*[^*]+\*$/.test(p)) return <b key={i}>{p.slice(1, -1)}</b>;
    if (/^_[^_]+_$/.test(p)) return <i key={i}>{p.slice(1, -1)}</i>;
    if (/^`[^`]+`$/.test(p)) return <code key={i}>{p.slice(1, -1)}</code>;
    if (/^⟦[^⟧]*⟧$/.test(p)) return <span key={i} className="slk-blank">{p.slice(1, -1)}</span>;
    return p;
  });
}

/**
 * Slack 메시지 미리보기. 채널 메시지 첫 줄은 제목처럼 굵게. thread가 있으면 스레드 답글(본문·버튼·첨부 이미지)까지 보여 준다.
 * plain: Slack 미연결이라 실제로는 "@이름" 대신 굵은 이름만 나가는 사람들. at: 보낸 시각 (없으면 "지금")
 */
export function SlackPreview({ text, thread, plain, at }: { text: string; thread?: { text: string; button?: string; files?: ReceiptView[] }; plain?: string[]; at?: string }) {
  const files = thread?.files ?? [];
  const [title, ...body] = text.split("\n");
  return (
    <div className="slack" role="group" aria-label="Slack 메시지 미리보기">
      <p className="slack-meta"><b>시끌북적 봇</b><span>{at ?? "지금"}</span></p>
      <p className="slack-title">{rich(title, plain)}</p>
      {body.length > 0 && <p className="slack-text">{rich(body.join("\n"), plain)}</p>}
      {thread && (
        <div className="slack-thread" role="group" aria-label="스레드 답글">
          <p className="slack-meta"><b>시끌북적 봇</b><span>스레드 답글</span></p>
          <p className="slack-text">{rich(thread.text, plain)}</p>
          {thread.button && <span className="slack-btn">{thread.button}</span>}
          {files.length > 0 && (
            <div className="slack-files">
              {files.map((f) =>
                f.thumb_url ? (
                  // eslint-disable-next-line @next/next/no-img-element -- signed URL 미리보기
                  <img key={f.id} src={f.thumb_url} alt={f.file_name} />
                ) : (
                  <span key={f.id} className="slack-file"><Icon name="file" />{f.file_name}</span>
                ),
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
