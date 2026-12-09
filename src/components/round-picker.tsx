"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

export type RoundOption = { key: string; label: string };

/**
 * 회차 선택기. 선택은 ?round=YYYY-MM 로 URL에 남는다.
 * 새 회차 화면을 받는 동안 data-pending: 선택 칸 아래 막대 + 그 줄 뒤 목록 흐림 (globals.css · Doan 캔버스 loading-drafts C)
 */
export function RoundPicker({ rounds, current }: { rounds: RoundOption[]; current: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const pathname = usePathname();
  const params = useSearchParams();
  const hrefFor = (key: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("round", key);
    return `${pathname}?${next.toString()}`;
  };

  return (
    <div className="picker" data-pending={pending ? "" : undefined}>
      <select
        className="select"
        aria-label="회차 선택"
        value={current}
        onChange={(e) => {
          const href = hrefFor(e.target.value);
          startTransition(() => router.push(href, { scroll: false }));
        }}
      >
        {rounds.map((r) => (
          <option key={r.key} value={r.key}>
            {r.label}
          </option>
        ))}
      </select>
    </div>
  );
}
