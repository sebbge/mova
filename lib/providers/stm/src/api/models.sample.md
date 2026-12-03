### `GET 200 /buses`

`https://api.montevideo.gub.uy/api/transportepublico/buses`

```json
[
  {
    "access": "COMÚN",
    "busId": "bus:50:490",
    "company": "CUTCSA",
    "companyId": 50,
    "destination": "CIUDAD VIEJA",
    "eType": "buses",
    "emissions": "Euro III",
    "frecuency": "11:01",
    "frecuencyId": 11010,
    "line": "158",
    "lineVariantId": 3927,
    "location": {
      "type": "Point",
      "coordinates": [
        -56.19702,
        -34.903442
      ]
    },
    "origin": "GRUTA DE LOURDES",
    "special": false,
    "speed": 21,
    "subline": "CIUDAD VIEJA - GRUTA DE LOURDES ",
    "subsystem": "Montevideo",
    "subsystemId": 1,
    "thermalConfort": "Sin datos",
    "timestamp": "2026-12-03T11:54:25-03:00"
  },
  {
    "access": "COMÚN",
    "busId": "bus:18:64",
    "company": "COPSA",
    "companyId": 18,
    "destination": "SANTA LUCIA",
    "destinationId": 540,
    "eType": "buses",
    "emissions": "Euro III",
    "frecuency": "11:30",
    "frecuencyId": 11300,
    "line": "2A",
    "lineVariantId": 5184,
    "location": {
      "type": "Point",
      "coordinates": [
        -56.214966,
        -34.860313
      ]
    },
    "origin": "Sin datos",
    "special": "Sin datos",
    "speed": 44,
    "subline": "MDEO./STA.LUCIA(CONTROL) (X GARZON, R.5 POR EMPALME)",
    "subsystem": "Metropolitano",
    "subsystemId": 4,
    "thermalConfort": "Calefacción",
    "timestamp": "2026-12-03T11:54:25-03:00"
  }
]
// 1694 total items, showing first 2
```

### `GET /buses/busstops/{busstopId}/upcomingbuses`

`https://api.montevideo.gub.uy/api/transportepublico/buses/busstops/3663/upcomingbuses?lines=128,151,169&amountperline=3`

```json
[
  {
    "access": "PISO BAJO",
    "busId": "50:1114",
    "companyName": "CUTCSA",
    "destination": "PORTONES",
    "distance": 18425,
    "emissions": "Euro V",
    "eta": 0,
    "line": "151",
    "lineVariantId": 9008,
    "location": {
      "type": "Point",
      "coordinates": [
        -56.188675,
        -34.891663
      ]
    },
    "origin": "COMPLEJO AMÉRICA",
    "position": 60,
    "special": false,
    "subline": "COMPLEJO AMERICA - PORTONES",
    "thermalConfort": "Aire Acondicionado"
  }
]
// 1 total items, showing first 1
```
