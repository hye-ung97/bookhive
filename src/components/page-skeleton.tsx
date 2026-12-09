"use client";

import { usePathname } from "next/navigation";
import { skeletonTitle } from "@/lib/skeleton-title";

const ROWS = [60, 48, 66];

/**
 * 다른 화면으로 옮기는 동안 본문 자리에 보이는 뼈대 (loading.tsx · Doan 캔버스 loading-drafts A).
 * 제목은 주소로 바로 알아 진짜 글자로, 나머지는 반짝이는 회색 칸(.skel). 모든 화면 같은 모양: 설명 줄 · 금액 칸 · 줄 목록.
 * 0.15초 뒤에 나타나서(globals.css .sk-page) 빨리 뜨는 화면에선 보이지 않는다
 */
export function PageSkeleton() {
  const title = skeletonTitle(usePathname());
  return (
    <div className="sk-page" aria-busy="true">
      <div className="page-head">
        <div>
          {title ? <h1 className="t-title">{title}</h1> : <span className="skel sk-title" />}
          <span className="skel sk-sub" />
        </div>
      </div>
      <div className="sk-box">
        <span className="sk-two"><span className="skel sk-w70" /><span className="skel sk-num" /></span>
        <span className="skel sk-thin" />
        <span className="skel" />
      </div>
      <div className="sk-sec">
        <div className="sk-sec-h"><span className="skel sk-h" /><span className="skel sk-w120" /></div>
        {ROWS.map((w) => (
          <div key={w} className="sk-item">
            <span className="sk-two">
              <span className="skel" style={{ width: `${w}%` }} />
              <span className="skel sk-thin" style={{ width: `${Math.round(w / 2) + 6}%` }} />
            </span>
            <span className="skel" />
            <span className="skel sk-btn" />
          </div>
        ))}
      </div>
      <p className="sr-only" role="status">불러오는 중</p>
    </div>
  );
}
