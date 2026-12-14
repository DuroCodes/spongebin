import { redirect } from "next/navigation";
import { EditorProvider } from "~/components/editor-provider";
import { MonacoEditor } from "~/components/monaco-editor";
import { getPasteById } from "~/actions/paste";
import { Header } from "~/components/header";
import { SITE_URL } from "~/constants/site";
import { parseStoredPaste } from "~/lib/paste-validation";

interface Props {
  params: Promise<{ id: string }>;
}

export default async function PastePage({ params }: Props) {
  const { id } = await params;
  const paste = await getPasteById(id);

  if (!paste) redirect("/");

  const { tabs, theme } = parseStoredPaste(paste);

  return (
    <EditorProvider
      initialTabs={tabs}
      initialActiveTabId={tabs[0]?.id ?? ""}
      initialTheme={theme}
    >
      <main className="flex h-[100dvh] flex-col overflow-hidden">
        <Header />
        <div className="min-h-0 flex-1">
          <MonacoEditor />
        </div>
      </main>
    </EditorProvider>
  );
}

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  const paste = await getPasteById(id);
  const ogImage = { url: "/sponge.png", alt: "spongebin" };

  if (!paste)
    return {
      title: "spongebin",
      description: "a pastebin made with sponge",
      robots: {
        index: false,
        follow: false,
      },
      openGraph: {
        type: "website",
        locale: "en_US",
        url: SITE_URL,
        siteName: "spongebin",
        title: "spongebin",
        description: "a pastebin made with sponge",
        images: [ogImage],
      },
      twitter: {
        card: "summary",
        title: "spongebin",
        description: "a pastebin made with sponge",
        images: ["/sponge.png"],
      },
    };

  const { id: pasteId, totalTabs, totalLines } = parseStoredPaste(paste);

  const title = `spongebin • ${pasteId}`;
  const description = `a paste containing ${totalTabs} file${totalTabs === 1 ? "" : "s"} and ${totalLines} lines`;
  const canonical = `${SITE_URL}/${pasteId}`;

  return {
    title,
    description,
    robots: {
      index: false,
      follow: false,
    },
    alternates: { canonical },
    openGraph: {
      type: "website",
      locale: "en_US",
      url: canonical,
      siteName: "spongebin",
      title,
      description,
      images: [ogImage],
    },
    twitter: {
      card: "summary",
      title,
      description,
      images: ["/sponge.png"],
    },
  };
}
