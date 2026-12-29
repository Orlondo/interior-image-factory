"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { AppHeader } from "@/components/streamline/AppHeader";
import { DetailsSection } from "@/components/streamline/DetailsSection";
import { AccessorySection } from "@/components/streamline/AccessorySection";
import { ExteriorSection } from "@/components/streamline/ExteriorSection";
import { HouseSection } from "@/components/streamline/HouseSection";
import { RoomDetailsSection } from "@/components/streamline/RoomDetailsSection";
import { ProductsSection } from "@/components/streamline/ProductsSection";
import { BatchManager } from "@/components/streamline/BatchManager";
import { GenerationPanel } from "@/components/streamline/GenerationPanel";
import { ImageReview } from "@/components/streamline/ImageReview";
import { LookSection } from "@/components/streamline/LookSection";
import { OutputSection } from "@/components/streamline/OutputSection";
import { RoomSection } from "@/components/streamline/RoomSection";
import { RedesignPhoto } from "@/components/streamline/RedesignPhoto";
import { SECONDARY_BUTTON_CLASS } from "@/components/streamline/fields";
import { SetupsRow } from "@/components/streamline/SetupsRow";
import { sumCounts } from "@/lib/roomMix";
import { liveLimitMessage } from "@/lib/roomSets";
import { getLookDetails, getLookValues } from "@/lib/looks";
import {
  SAVED_LOOKS_KEY,
  SAVED_SETUPS_KEY,
  makeId,
  parseSavedLooks,
  parseSavedSetups,
  cleanName,
  type SavedLook,
  type SavedSetup,
} from "@/lib/savedItems";
import { DEFAULT_SETUP, interiorImageCount, type Setup } from "@/lib/setup";
import { useGeneration } from "@/lib/useGeneration";
import { useSectionState } from "@/lib/useSectionState";
import { useSavedItems } from "@/lib/useSavedItems";

export default function Home() {
  const [setup, setSetup] = useState<Setup>(DEFAULT_SETUP);
  const [isCustomizeOpen, setIsCustomizeOpen] = useState(false);
  const [isRedesignOpen, setIsRedesignOpen] = useState(false);
  const sections = useSectionState();
  const generation = useGeneration();
  const savedLooks = useSavedItems<SavedLook>(SAVED_LOOKS_KEY, parseSavedLooks);
  const savedSetups = useSavedItems<SavedSetup>(SAVED_SETUPS_KEY, parseSavedSetups);

  const update = useCallback((patch: Partial<Setup>) => {
    setSetup((previous) => ({ ...previous, ...patch }));
  }, []);

  const canGenerate =
    (setup.roomSplitMode !== "custom" ||
      setup.rooms.length < 2 ||
      sumCounts(setup.rooms, setup.roomCounts) === interiorImageCount(setup)) &&
    liveLimitMessage(setup.maxImages, setup.anglesPerRoom, setup.sameHouse) === null;

  function saveLook(name: string, includeDetails: boolean): string | null {
    const result = savedLooks.save([
      ...savedLooks.items,
      {
        id: makeId(),
        name: cleanName(name),
        values: getLookValues(setup),
        ...(includeDetails ? { details: getLookDetails(setup) } : {}),
      },
    ]);

    return result.ok ? null : result.message;
  }

  function saveSetup(name: string): string | null {
    const result = savedSetups.save([
      ...savedSetups.items,
      { id: makeId(), name: cleanName(name), setup },
    ]);

    return result.ok ? null : result.message;
  }

  function applySetup(id: string) {
    const found = savedSetups.items.find((item) => item.id === id);

    if (found) {
      setSetup(found.setup);
    }
  }

  return (
    <>
      <AppHeader
        secondRow={!isRedesignOpen ? (
          <SetupsRow
            savedSetups={savedSetups.items}
            onSave={saveSetup}
            onApply={applySetup}
            onDelete={(id) => savedSetups.save(savedSetups.items.filter((item) => item.id !== id))}
            onReset={() => setSetup(DEFAULT_SETUP)}
          />
        ) : undefined}
        actions={!isRedesignOpen ? (
          <>
            <button
              type="button"
              className={SECONDARY_BUTTON_CLASS}
              aria-label="Expand all"
              onClick={() => sections.setAll(true)}
            >
              <span className="sm:hidden">Expand</span>
              <span className="hidden sm:inline">Expand all</span>
            </button>
            <button
              type="button"
              className={SECONDARY_BUTTON_CLASS}
              aria-label="Collapse all"
              onClick={() => sections.setAll(false)}
            >
              <span className="sm:hidden">Collapse</span>
              <span className="hidden sm:inline">Collapse all</span>
            </button>
          </>
        ) : undefined}
      />
      <main className="mx-auto w-full max-w-7xl overflow-x-hidden px-4 py-6 text-[#F5F7FA] sm:px-6 lg:px-10">
        <div className="space-y-4">
          <RedesignPhoto isOpen={isRedesignOpen} onToggle={() => setIsRedesignOpen((open) => !open)} />
          <div hidden={isRedesignOpen} className="space-y-4">
          <div className="rounded-[20px] border border-[#262B36] bg-[#171A21] p-4 text-sm">
            <Link href="/additional-options" className="font-medium text-[#8DB6FF] underline">Open additional-options generator</Link>
            <p className="mt-1 text-[#98A2B3]">Use the other generator&apos;s room and finish options separately.</p>
          </div>
          <RoomSection
            setup={setup}
            update={update}
            isOpen={sections.state.room}
            onToggle={() => sections.toggle("room")}
          />

          <HouseSection setup={setup} update={update} />
          <RoomDetailsSection setup={setup} update={update} />
          <ProductsSection setup={setup} update={update} />

          <ExteriorSection setup={setup} update={update} />

          <AccessorySection setup={setup} update={update} />

          <LookSection
            setup={setup}
            update={update}
            savedLooks={savedLooks.items}
            onSaveLook={saveLook}
            onDeleteLook={(id) => savedLooks.save(savedLooks.items.filter((item) => item.id !== id))}
            isOpen={sections.state.look}
            onToggle={() => sections.toggle("look")}
            isCustomizeOpen={isCustomizeOpen}
            onToggleCustomize={() => setIsCustomizeOpen((previous) => !previous)}
          />

          <DetailsSection
            setup={setup}
            update={update}
            isOpen={sections.state.details}
            onToggle={() => sections.toggle("details")}
          />

          <OutputSection
            setup={setup}
            update={update}
            isOpen={sections.state.output}
            onToggle={() => sections.toggle("output")}
          />

          <GenerationPanel
            setup={setup}
            isGenerating={generation.isGenerating}
            generationUiState={generation.generationUiState}
            generationProgress={generation.generationProgress}
            generationStatusMessage={generation.generationStatusMessage}
            canGenerate={canGenerate}
            onGenerate={() => generation.generate(setup)}
            onCancel={generation.cancelGeneration}
          />

          <BatchManager busy={generation.isGenerating} activeBatchId={generation.activeBatchId} onResume={generation.resumeBatch} onPause={generation.pauseMonitoring} />

          <ImageReview
            images={generation.images}
            aspectRatio={setup.aspectRatio}
            isOpen={sections.state.results}
            onToggle={() => sections.toggle("results")}
          />
          </div>
        </div>
      </main>
    </>
  );
}
