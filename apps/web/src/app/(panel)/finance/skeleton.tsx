import { ChartBone, KpiBone, ListBone, PageLoading, TabsBone, TitleBone } from "@/components/page-loading";

// Finance overview: tabs, the KPI tiles, the net-worth/cash-flow charts, recent transactions.
export default function Skeleton() {
  return (
    <PageLoading className="flex flex-col gap-5">
      <TitleBone actions={1} />
      <TabsBone count={2} />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <KpiBone />
        <KpiBone />
        <KpiBone />
        <KpiBone />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartBone />
        <ChartBone />
      </div>
      <ListBone rows={6} leading="dot" />
    </PageLoading>
  );
}
