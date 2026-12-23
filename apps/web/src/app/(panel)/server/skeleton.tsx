import { ChartBone, KpiBone, ListBone, PageLoading, TitleBone } from "@/components/page-loading";

// Server: the four gauges, the history charts, then the container list.
export default function Skeleton() {
  return (
    <PageLoading className="flex flex-col gap-8">
      <TitleBone />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiBone />
        <KpiBone />
        <KpiBone />
        <KpiBone />
      </div>
      <ChartBone />
      <ListBone rows={8} leading="dot" />
    </PageLoading>
  );
}
