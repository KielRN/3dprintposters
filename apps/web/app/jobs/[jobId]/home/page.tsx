import { PromoBar } from "@/components/promo/PromoBits";
import { HomeClaimView } from "@/components/storyfront/HomeClaimView";

type JobHomePageProps = {
  params: Promise<{
    jobId: string;
  }>;
};

export default async function JobHomePage({ params }: JobHomePageProps) {
  const { jobId } = await params;

  return (
    <main className="min-h-screen bg-[var(--page-bg)] text-[var(--ink)]">
      <PromoBar />
      <div className="px-5 py-5 sm:px-7 lg:px-10">
        <div className="mx-auto w-full max-w-5xl">
          <HomeClaimView jobId={jobId} />
        </div>
      </div>
    </main>
  );
}
