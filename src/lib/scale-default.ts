// The bank's default scale set (probability, severity, grid, colours, control criteria). Mirrors default_scale_config() in the database:
// organizations get their own editable copy per company; this one is the fallback and the fixture for the tests.
import type { ScaleSet } from "./scoring";

export const DEFAULT_SCALE: ScaleSet = {
  "probability": [
    {
      "name": {
        "es": "Rara vez (cada 10 años o más)",
        "en": "Rare (every 10 years or more)"
      },
      "description": {
        "es": "Puede ocurrir una vez cada 10 años o más.",
        "en": "May happen once every 10 years or more."
      },
      "value": 5
    },
    {
      "name": {
        "es": "Ocasional (cada 5 años)",
        "en": "Occasional (every 5 years)"
      },
      "description": {
        "es": "Puede ocurrir una vez cada 5 años.",
        "en": "May happen once every 5 years."
      },
      "value": 10
    },
    {
      "name": {
        "es": "Poco frecuente (anual)",
        "en": "Infrequent (yearly)"
      },
      "description": {
        "es": "Puede ocurrir una vez al año.",
        "en": "May happen once a year."
      },
      "value": 25
    },
    {
      "name": {
        "es": "Frecuente (trimestral)",
        "en": "Frequent (quarterly)"
      },
      "description": {
        "es": "Puede ocurrir una vez por trimestre.",
        "en": "May happen once a quarter."
      },
      "value": 50
    },
    {
      "name": {
        "es": "Muy frecuente (mensual)",
        "en": "Very frequent (monthly)"
      },
      "description": {
        "es": "Puede ocurrir una vez al mes o más.",
        "en": "May happen once a month or more."
      },
      "value": 75
    }
  ],
  "dimensions": [
    {
      "id": "eco",
      "name": {
        "es": "Económico",
        "en": "Economic"
      },
      "weight": 30,
      "active": true,
      "levels": [
        {
          "description": {
            "es": "Hasta Q185,000",
            "en": "Up to Q185,000"
          },
          "active": true
        },
        {
          "description": {
            "es": "De Q185,000 a Q370,000",
            "en": "Q185,000 to Q370,000"
          },
          "active": true
        },
        {
          "description": {
            "es": "De Q370,000 a Q555,000",
            "en": "Q370,000 to Q555,000"
          },
          "active": true
        },
        {
          "description": {
            "es": "De Q555,000 a Q740,000",
            "en": "Q555,000 to Q740,000"
          },
          "active": true
        },
        {
          "description": {
            "es": "Más de Q740,000",
            "en": "Above Q740,000"
          },
          "active": true
        }
      ]
    },
    {
      "id": "legal",
      "name": {
        "es": "Legal",
        "en": "Legal"
      },
      "weight": 30,
      "active": true,
      "levels": [
        {
          "description": {
            "es": "Observación sin sanción",
            "en": "Observation without penalty"
          },
          "active": true
        },
        {
          "description": {
            "es": "Amonestación o requerimiento del regulador",
            "en": "Warning or request from the regulator"
          },
          "active": true
        },
        {
          "description": {
            "es": "Multa menor o proceso administrativo",
            "en": "Minor fine or administrative proceeding"
          },
          "active": true
        },
        {
          "description": {
            "es": "Multa significativa o demanda",
            "en": "Significant fine or lawsuit"
          },
          "active": true
        },
        {
          "description": {
            "es": "Sanción grave, suspensión o pérdida de licencia",
            "en": "Severe sanction, suspension or loss of licence"
          },
          "active": true
        }
      ]
    },
    {
      "id": "rep",
      "name": {
        "es": "Reputacional",
        "en": "Reputational"
      },
      "weight": 25,
      "active": true,
      "levels": [
        {
          "description": {
            "es": "Sin difusión; conocimiento interno",
            "en": "No exposure; known internally only"
          },
          "active": true
        },
        {
          "description": {
            "es": "Quejas aisladas de clientes",
            "en": "Isolated customer complaints"
          },
          "active": true
        },
        {
          "description": {
            "es": "Difusión local o en redes sociales",
            "en": "Local or social media exposure"
          },
          "active": true
        },
        {
          "description": {
            "es": "Cobertura en medios nacionales",
            "en": "National media coverage"
          },
          "active": true
        },
        {
          "description": {
            "es": "Pérdida generalizada de confianza",
            "en": "Widespread loss of trust"
          },
          "active": true
        }
      ]
    },
    {
      "id": "tec",
      "name": {
        "es": "Tecnológico",
        "en": "Technological"
      },
      "weight": 15,
      "active": true,
      "levels": [
        {
          "description": {
            "es": "Falla menor sin interrupción",
            "en": "Minor fault without interruption"
          },
          "active": true
        },
        {
          "description": {
            "es": "Interrupción breve de un servicio no crítico",
            "en": "Short interruption of a non-critical service"
          },
          "active": true
        },
        {
          "description": {
            "es": "Interrupción de un servicio crítico por horas",
            "en": "Critical service interrupted for hours"
          },
          "active": true
        },
        {
          "description": {
            "es": "Interrupción de servicios críticos por un día o más",
            "en": "Critical services interrupted for a day or more"
          },
          "active": true
        },
        {
          "description": {
            "es": "Pérdida de datos o caída total prolongada",
            "en": "Data loss or prolonged total outage"
          },
          "active": true
        }
      ]
    }
  ],
  "severityNames": [
    {
      "es": "Inferior",
      "en": "Minimal"
    },
    {
      "es": "Bajo",
      "en": "Low"
    },
    {
      "es": "Moderado",
      "en": "Moderate"
    },
    {
      "es": "Crítico",
      "en": "Critical"
    },
    {
      "es": "Catastrófico",
      "en": "Catastrophic"
    }
  ],
  "points": [
    20,
    45,
    65,
    85,
    100
  ],
  "severityBands": [
    10,
    25,
    50,
    75
  ],
  "probabilityBands": [
    5.1,
    10.1,
    25.1,
    50.1
  ],
  "grid": {
    "1-1": "inferior",
    "1-2": "inferior",
    "1-3": "bajo",
    "1-4": "bajo",
    "1-5": "bajo",
    "2-1": "inferior",
    "2-2": "bajo",
    "2-3": "bajo",
    "2-4": "alto",
    "2-5": "alto",
    "3-1": "inferior",
    "3-2": "bajo",
    "3-3": "alto",
    "3-4": "alto",
    "3-5": "critico",
    "4-1": "bajo",
    "4-2": "bajo",
    "4-3": "alto",
    "4-4": "critico",
    "4-5": "critico",
    "5-1": "bajo",
    "5-2": "alto",
    "5-3": "alto",
    "5-4": "critico",
    "5-5": "critico"
  },
  "levels": [
    {
      "key": "inferior",
      "name": {
        "es": "Inferior",
        "en": "Minimal"
      },
      "color": "#00B0F0"
    },
    {
      "key": "bajo",
      "name": {
        "es": "Bajo",
        "en": "Low"
      },
      "color": "#00B050"
    },
    {
      "key": "alto",
      "name": {
        "es": "Alto",
        "en": "High"
      },
      "color": "#FFFF00"
    },
    {
      "key": "critico",
      "name": {
        "es": "Crítico",
        "en": "Critical"
      },
      "color": "#FF0000"
    }
  ],
  "actionPlanLevels": [
    "alto",
    "critico"
  ],
  "control": {
    "design": [
      {
        "key": "d_responsable",
        "weight": 10,
        "max": 2
      },
      {
        "key": "d_mejora",
        "weight": 10,
        "max": 3
      },
      {
        "key": "d_finalidad",
        "weight": 15,
        "max": 3
      },
      {
        "key": "d_ejecucion",
        "weight": 25,
        "max": 3
      },
      {
        "key": "d_frecuencia",
        "weight": 25,
        "max": 4
      },
      {
        "key": "d_evidencia",
        "weight": 15,
        "max": 4
      }
    ],
    "execution": [
      {
        "key": "e_eventos",
        "weight": 20
      },
      {
        "key": "e_diseno",
        "weight": 40
      },
      {
        "key": "e_evidencia",
        "weight": 40
      }
    ],
    "factors": [
      0,
      0.3,
      0.6,
      0.95
    ]
  }
};
