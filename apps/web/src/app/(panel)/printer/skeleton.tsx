import { Bone, KpiBone, PageLoading, TitleBone } from "@/components/page-loading";

// Printer: the status card (camera/image, job name, progress bar) and the temperatures.
export default function Skeleton() {
  return (
    <PageLoading className="flex flex-col gap-3">
      <TitleBone />
      <div className="card flex flex-col gap-4 p-4">
        <Bone className="aspect-video w-full rounded-lg" />
        <Bone className="h-5 w-1/2" />
        <Bone className="h-2 w-full rounded-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <KpiBone />
        <KpiBone />
        <KpiBone />
      </div>
    </PageLoading>
  );
}
