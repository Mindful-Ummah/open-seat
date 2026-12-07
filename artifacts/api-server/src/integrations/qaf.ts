export interface QafPassage {
  textArabic: string;
  textTranslation: string;
  sourceName: string;
  reference: string;
  grading: string | null;
}

const MOCK_PASSAGES: QafPassage[] = [
  {
    textArabic: "مَنْ فَطَّرَ صَائِمًا كَانَ لَهُ مِثْلُ أَجْرِهِ غَيْرَ أَنَّهُ لَا يَنْقُصُ مِنْ أَجْرِ الصَّائِمِ شَيْئًا",
    textTranslation:
      "Whoever provides food for a fasting person to break their fast will have a reward like theirs, without that detracting from the fasting person's reward in the slightest.",
    sourceName: "Jami` at-Tirmidhi",
    reference: "Book 8, Hadith 807",
    grading: "Hasan Sahih",
  },
];

export function isQafConfigured(): boolean {
  return Boolean(process.env["QAF_API_KEY"]);
}

export async function searchPassages(query: string): Promise<QafPassage[]> {
  if (!query.trim()) return MOCK_PASSAGES;
  return MOCK_PASSAGES;
}
