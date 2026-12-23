import { CardBone, ChartBone, KpiBone, PageLoading, TitleBone } from "@/components/page-loading";

// One container: name with start/stop/restart, its numbers, its chart and its log.
export default function Skeleton() {
  return (
    <PageLoading className="flex flex-col gap-6">
      <TitleBone actions={3} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiBone />
        <KpiBone />
        <KpiBone />
        <KpiBone />
      </div>
      <ChartBone />
      <CardBone lines={8} />
    </PageLoading>
  );
}
