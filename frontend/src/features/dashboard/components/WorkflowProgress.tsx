//von Larissa erstellt für Homescreen
import { ArrowRight, Check } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Card } from "./Card";
import { QueryState } from "./QueryState";
import { useWorkflow } from "../hooks";
import type { StepStatus } from "../types";

function StepDot({ status, index }: { status: StepStatus; index: number }) {
  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
        status === "completed" && "border-primary bg-primary text-primary-foreground",
        status === "current" && "border-primary bg-primary text-primary-foreground ring-4 ring-primary/20",
        status === "upcoming" && "bg-background text-muted-foreground",
      )}
    >
      {status === "completed" ? <Check className="size-4" strokeWidth={3} /> : index + 1}
    </span>
  );
}

export function WorkflowProgress() {
  const query = useWorkflow();
  const navigate = useNavigate();
  const data = query.data;

  return (
    <Card>
      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        onRetry={() => void query.refetch()}
        rows={2}
      >
        {data && (
          <>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
                  Current workflow
                </p>
                <h2 className="mt-2 text-base">{data.title}</h2>
              </div>
              <Button
                className="h-10 gap-2 px-4 font-semibold"
                onClick={() => navigate(data.action.to)}
              >
                {data.action.label}
                <ArrowRight />
              </Button>
            </div>

            <ol className="mt-6 flex flex-col gap-4 md:flex-row md:items-center md:gap-0">
              {data.steps.map((step, i) => {
                const isLast = i === data.steps.length - 1;
                return (
                  <li
                    key={step.id}
                    aria-current={step.status === "current" ? "step" : undefined}
                    className={cn("flex items-center gap-3 md:gap-3", !isLast && "md:flex-1")}
                  >
                    <StepDot status={step.status} index={i} />
                    <div className="leading-tight">
                      <p className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Step {i + 1}
                      </p>
                      <p
                        className={cn(
                          "text-xs font-semibold",
                          step.status === "upcoming" && "text-muted-foreground",
                        )}
                      >
                        {step.label}
                      </p>
                    </div>
                    {!isLast && (
                      <span
                        aria-hidden
                        className={cn(
                          "ml-3 hidden h-px flex-1 md:block",
                          step.status === "completed" ? "bg-primary/60" : "bg-border",
                        )}
                      />
                    )}
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </QueryState>
    </Card>
  );
}