import { coverAt } from "@/lib/books/yes24-book";
import { Icon } from "./icon";

/**
 * yes24 표지 (yes24 Open API의 cover 주소). 표지가 없으면 점선 칸에 책 아이콘.
 * size M은 작은 자리(일지·확인창)용 작은 이미지
 */
export function BookCover({ src, size = "L", className }: { src: string | null | undefined; size?: "L" | "M"; className?: string }) {
  const url = coverAt(src, size);
  if (!url) {
    return (
      <span className={`cv cv-none${className ? ` ${className}` : ""}`} aria-hidden="true">
        <Icon name="book" />
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- yes24 이미지 서버의 표지를 그대로 쓴다 (우리 쪽에 다시 저장하지 않음)
  return <img className={`cv${className ? ` ${className}` : ""}`} src={url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />;
}

/** 화면 아래 출처 표시 (약관: 회사를 출처로 표기). 로고는 yes24가 API로 주는 로고 이미지 */
export function Yes24Credit({ lead = "도서 정보 제공", children }: { lead?: string; children?: React.ReactNode }) {
  return (
    <div className="yes-credit">
      <span>
        {lead}
        {/* eslint-disable-next-line @next/next/no-img-element -- yes24 API meta.logoUrl */}
        <img className="yes-logo" src="https://image.yes24.com/sysimage/apis/openapi/images/logoN4.svg" alt="YES24" />
      </span>
      {children && <span>{children}</span>}
    </div>
  );
}
