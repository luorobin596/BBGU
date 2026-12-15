export function querySummaryLines(cases: ReadonlyArray<{
  caseNumber: string;
  progress: string;
  rocSubmittedDate: string | null;
}>) {
  return cases.map(({ caseNumber, progress, rocSubmittedDate }, index) => {
    return `第 ${index + 1} 列｜案號 ${caseNumber}｜申請進度 ${progress}｜送審日期（民國） ${rocSubmittedDate ?? "空白"}`;
  });
}
