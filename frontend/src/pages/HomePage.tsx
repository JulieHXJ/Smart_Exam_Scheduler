import { Link } from "react-router-dom";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { isDemo } from "@/lib/demo";

export function HomePage() {
  return (
    <>
      <PageHeader
        title="Home"
        description={isDemo ? "Select sample exams and try setting up an exam schedule." : undefined}
      />
      {isDemo && (
        <Button asChild>
          <Link to="/planning/exams">Open exam planning</Link>
        </Button>
      )}
    </>
  );
}
