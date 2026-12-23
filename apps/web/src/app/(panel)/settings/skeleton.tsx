import { Bone, PageLoading, TitleBone } from "@/components/page-loading";

// Settings: account, display and security sections, each a heading over cards.
export default function Skeleton() {
  return (
    <PageLoading className="flex max-w-2xl flex-col gap-8">
      <TitleBone />
      {[2, 1, 2].map((cards, s) => (
        <section key={s} className="flex flex-col gap-4">
          <Bone className="h-6 w-32" />
          {Array.from({ length: cards }, (_, i) => (
            <div key={i} className="card flex flex-col gap-3 p-5">
              <Bone className="h-4 w-24" />
              <Bone className="h-10 w-full rounded-lg" />
              <Bone className="h-10 w-28 rounded-lg" />
            </div>
          ))}
        </section>
      ))}
    </PageLoading>
  );
}
