export interface QuranVerse {
  textArabic: string;
  textTranslation: string;
  sourceName: string;
  reference: string;
}

const MOCK_VERSES: QuranVerse[] = [
  {
    textArabic: "وَيُطْعِمُونَ الطَّعَامَ عَلَىٰ حُبِّهِ مِسْكِينًا وَيَتِيمًا وَأَسِيرًا",
    textTranslation:
      "And they give food in spite of love for it to the needy, the orphan, and the captive.",
    sourceName: "Surah Al-Insan",
    reference: "Quran 76:8",
  },
];

export function isQuranConfigured(): boolean {
  return Boolean(process.env["QURAN_API_KEY"]);
}

export async function getVerse(_reference: string): Promise<QuranVerse> {
  return MOCK_VERSES[0]!;
}
