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
            "es": "Más de Q185,000 y hasta Q370,000",
            "en": "Over Q185,000 and up to Q370,000"
          },
          "active": true
        },
        {
          "description": {
            "es": "Más de Q370,000 y hasta Q555,000",
            "en": "Over Q370,000 and up to Q555,000"
          },
          "active": true
        },
        {
          "description": {
            "es": "Más de Q555,000 y hasta Q740,000",
            "en": "Over Q555,000 and up to Q740,000"
          },
          "active": true
        },
        {
          "description": {
            "es": "Más de Q740,000",
            "en": "Over Q740,000"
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
            "es": "Reclamos o quejas ante los entes reguladores.",
            "en": "Claims or complaints filed with the regulators."
          },
          "active": true
        },
        {
          "description": {
            "es": "Recomendaciones u observaciones realizadas por los entes reguladores.",
            "en": "Recommendations or observations made by the regulators."
          },
          "active": true
        },
        {
          "description": {
            "es": "Demandas o denuncias de grupos de interés / Responsabilidad civil por daños a terceros / Incumplimiento de obligaciones contractuales / Uso indebido de marcas por terceros, laborales, etc.",
            "en": "Lawsuits or complaints from stakeholders / Civil liability for damage to third parties / Breach of contractual obligations / Misuse of trademarks by third parties, labour claims, etc."
          },
          "active": true
        },
        {
          "description": {
            "es": "Pérdidas económicas / Imposición de multas y/o sanciones de los entes reguladores / Sanciones de índole internacional (incumplimientos con corresponsales, FATCA, etc.).",
            "en": "Economic losses / Fines and/or sanctions imposed by the regulators / International sanctions (breaches with correspondents, FATCA, etc.)."
          },
          "active": true
        },
        {
          "description": {
            "es": "Intervención de los entes reguladores / Vinculación a hechos delictivos.",
            "en": "Intervention by the regulators / Link to criminal acts."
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
            "es": "No impacta de forma directa a la reputación de El Crédito ante la opinión de forma masiva.",
            "en": "Does not directly affect El Crédito's reputation with the public at large."
          },
          "active": true
        },
        {
          "description": {
            "es": "Afecta de forma indirecta la reputación de El Crédito ante la opinión pública.",
            "en": "Indirectly affects El Crédito's reputation with the public."
          },
          "active": true
        },
        {
          "description": {
            "es": "Afecta de manera directa, la situación llega a los medios de comunicación, se activan monitoreos de medios y protocolos de atención.",
            "en": "Direct effect: the situation reaches the media; media monitoring and response protocols are activated."
          },
          "active": true
        },
        {
          "description": {
            "es": "Afecta de manera directa, la situación llega a los medios de comunicación, se activan monitoreos reactivos y protocolos de atención y comunicación con posiciones oficiales.",
            "en": "Direct effect: the situation reaches the media; reactive monitoring and response and communication protocols with official statements are activated."
          },
          "active": true
        },
        {
          "description": {
            "es": "Afecta de manera directa, la situación llega a los medios de comunicación, se pronuncia la Superintendencia de Bancos y entidades financieras.",
            "en": "Direct effect: the situation reaches the media; the Superintendency of Banks and financial institutions make statements."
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
            "es": "Degradación mínima o imperceptible en sistemas no críticos o secundarios. No afecta la atención al cliente ni la operación. Se resuelve con soporte de primer nivel en minutos.",
            "en": "Minimal or imperceptible degradation of non-critical or secondary systems. No effect on customer service or operations. Solved by first-level support in minutes."
          },
          "active": true
        },
        {
          "description": {
            "es": "Falla parcial en sistemas de soporte (ej. Intranet, herramientas administrativas). Existen alternativas o procesos manuales activos.",
            "en": "Partial failure of support systems (e.g. intranet, administrative tools). Alternatives or manual processes are in place."
          },
          "active": true
        },
        {
          "description": {
            "es": "Interrupción parcial o intermitencia en sistemas clave de cara al cliente o la operación principal (ej. lentitud en canales de venta, fallas en reportería). Afecta acuerdos de nivel de servicio (SLA) internos sin paralizar el negocio.",
            "en": "Partial or intermittent interruption of key customer-facing or core operation systems (e.g. slow sales channels, reporting failures). Affects internal service level agreements (SLA) without stopping the business."
          },
          "active": true
        },
        {
          "description": {
            "es": "Indisponibilidad total de sistemas core o infraestructura crítica (ej. caída del ERP, banca en línea) por varias horas. Interrupción severa de la operación que afecta a una parte significativa de los clientes.",
            "en": "Core systems or critical infrastructure fully unavailable (e.g. ERP or online banking down) for several hours. Severe interruption of operations affecting a significant share of customers."
          },
          "active": true
        },
        {
          "description": {
            "es": "Parálisis total y prolongada del negocio (RTO mayor a 24 horas) o destrucción/pérdida permanente de integridad en datos críticos (ej. ataque de Ransomware masivo sin respaldos viables). Requiere activar el Plan de Continuidad de Negocio (BCP).",
            "en": "Total and prolonged standstill of the business (RTO over 24 hours) or destruction/permanent loss of integrity of critical data (e.g. massive ransomware attack without viable backups). Requires activating the Business Continuity Plan (BCP)."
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
