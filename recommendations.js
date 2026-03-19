const PEST_DB = {
  "Brown Plant Hopper": {
    icon: "BPH",
    scientificName: "Nilaparvata lugens",
    description: "Sucks sap from the base of tillers and can cause hopper burn.",
    actions: [
      "Spray neem oil solution on affected areas.",
      "Drain the field for 3 to 5 days to reduce humidity.",
      "Apply a recommended insecticide only if infestation is severe.",
      "Monitor the field daily for population buildup.",
      "Remove weeds around field borders."
    ],
    prevention: "Avoid excessive nitrogen fertilizer and use resistant rice varieties when available.",
    tempRange: { min: 25, max: 35 },
    humidityThreshold: 70
  },
  "Leaf Folder": {
    icon: "LF",
    scientificName: "Cnaphalocrocis medinalis",
    description: "Larvae fold rice leaves and feed inside, leaving white papery streaks.",
    actions: [
      "Remove and destroy folded leaves in early infestation.",
      "Use pheromone traps to monitor adult moths.",
      "Apply a neem-based pesticide when appropriate.",
      "Use a recommended insecticide only when threshold levels are crossed.",
      "Encourage natural predators such as spiders and parasitoids."
    ],
    prevention: "Plant at recommended spacing and avoid excess nitrogen.",
    tempRange: { min: 22, max: 32 },
    humidityThreshold: 65
  },
  "Stem Borer": {
    icon: "SB",
    scientificName: "Scirpophaga incertulas",
    description: "Larvae bore into stems and can cause dead heart or white ear symptoms.",
    actions: [
      "Clip and destroy egg masses found on leaves.",
      "Use recommended biocontrol methods where available.",
      "Apply a suitable granule or spray only when infestation is above threshold.",
      "Avoid staggered planting within the same area.",
      "Monitor affected sections of the field closely."
    ],
    prevention: "Use synchronous planting and destroy crop residues after harvest.",
    tempRange: { min: 26, max: 36 },
    humidityThreshold: 60
  },
  "Healthy Crop": {
    icon: "OK",
    scientificName: null,
    description: "No major pest symptoms detected in the uploaded image.",
    actions: [
      "Continue regular field monitoring.",
      "Maintain proper water management.",
      "Follow the planned fertilizer schedule.",
      "Keep field borders clean and weed free."
    ],
    prevention: "Maintain good agronomic practices to keep the crop healthy.",
    tempRange: { min: 20, max: 35 },
    humidityThreshold: 80
  }
};

const UNKNOWN_PEST = {
  icon: "?",
  scientificName: "Unknown",
  description: "This pest class is not in the website knowledge base.",
  actions: [
    "Take a clearer image of the affected plant.",
    "Consult a local agricultural officer for confirmation.",
    "Avoid applying pesticide without proper identification.",
    "Isolate the affected area if spread is suspected."
  ],
  prevention: "Keep monitoring and maintain good crop hygiene.",
  tempRange: { min: 20, max: 40 },
  humidityThreshold: 70
};

function calculateRisk(pestName, temperature, humidity) {
  const pest = PEST_DB[pestName] || UNKNOWN_PEST;
  let score = 0;

  if (pestName === "Healthy Crop") {
    return { level: "LOW", score: 5, color: "#22c55e" };
  }

  if (humidity >= pest.humidityThreshold + 15) score += 40;
  else if (humidity >= pest.humidityThreshold) score += 25;
  else if (humidity >= pest.humidityThreshold - 10) score += 10;

  if (temperature >= pest.tempRange.min && temperature <= pest.tempRange.max) score += 35;
  else if (temperature >= pest.tempRange.min - 3 && temperature <= pest.tempRange.max + 3) score += 15;

  if (!PEST_DB[pestName]) score += 20;

  if (score >= 60) return { level: "HIGH", score, color: "#ef4444" };
  if (score >= 30) return { level: "MEDIUM", score, color: "#f59e0b" };
  return { level: "LOW", score, color: "#22c55e" };
}

function getPestInfo(pestName) {
  return PEST_DB[pestName] || { ...UNKNOWN_PEST, name: pestName };
}
