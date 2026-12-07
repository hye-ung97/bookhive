import Link from "next/link";

const DEV_MAIL = "hyeyeong.sung@day1company.co.kr";
/** yes24 Open API meta.logoUrl */
const YES24_LOGO = "https://image.yes24.com/sysimage/apis/openapi/images/logoN4.svg";

/**
 * 화면 맨 아래 회색 한 줄. 로그인 전 화면은 메일 주소가 스팸 수집 봇에 걸리지 않게 contact={false}로 메일을 뺀다.
 * yes24 자료(추천 목록·표지)를 보여 주는 화면은 yes24={true}로 크레딧 맨 앞에 출처를 붙인다 (약관: 회사를 출처로 표기)
 */
export function SiteFooter({ contact = true, yes24 = false }: { contact?: boolean; yes24?: boolean }) {
  return (
    <footer className="foot">
      <div className="foot-in">
        <span><b>시끌북적</b> · 사내 독서 동아리</span>
        <span className="foot-line">
          {yes24 && (
            <span className="foot-yes">
              도서 정보 제공
              {/* eslint-disable-next-line @next/next/no-img-element -- yes24가 API로 주는 로고 이미지 */}
              <img className="yes-logo" src={YES24_LOGO} alt="YES24" />
            </span>
          )}
          <span>
            Design by{" "}
            <a href="https://github.com/SInhyeokKang/doan-design" target="_blank" rel="noopener noreferrer" aria-label="Doan GitHub 새 탭에서 열기">
              <b>Doan</b>
            </a>
          </span>
          <span>
            Detail by <b>NKLee</b>
          </span>
          {contact && (
            <span>
              Made by <a href={`mailto:${DEV_MAIL}?subject=${encodeURIComponent("[시끌북적] ")}`}>{DEV_MAIL}</a>
            </span>
          )}
          <span><Link href="/privacy">개인정보처리방침</Link></span>
        </span>
      </div>
    </footer>
  );
}
