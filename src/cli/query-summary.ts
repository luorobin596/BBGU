export function querySummaryLines(cases: ReadonlyArray<{
  caseNumber: string;
  progress: string;
  rocSubmittedDate: string | null;
}>) {
  return cases.map(({ caseNumber, progress, rocSubmittedDate }, index) => {
    const maskedNumber = caseNumber.length > 4 ? "••••" + caseNumber.slice(-4) : "••••";
    return `第 ${index + 1} 列｜案號 ${maskedNumber}｜申請進度 ${progress}｜送審日期（民國） ${rocSubmittedDate ?? "空白"}`;
  });
}
