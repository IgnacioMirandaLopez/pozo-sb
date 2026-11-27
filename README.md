# Pozo SB

Ahorro rotativo (pandero) para comerciantes de San Bernardo, con una **reserva solidaria** que compensa a quienes sufren una inundación. Prototipo del hackathon Avalanche Fuji (IN3863). Todo funciona con AVAX de prueba, sin valor real.

## El problema

Los comerciantes de San Bernardo ahorran en grupo mediante panderos informales: dependen de la confianza en quien administra el dinero, y una inundación puede dejar a alguien sin capital sin red de apoyo. Pozo SB reemplaza al tercero de confianza por un contrato inteligente que aplica las reglas por sí solo.

## Cómo funciona

- Participan 3 comerciantes. La cuota es de 0,01 AVAX.
- Al unirse se pagan 2 cuotas: una es la **garantía** y la otra es la cuota de la ronda 1.
- En cada ronda todos pagan una cuota y **cobra uno distinto**, en el orden en que se unieron.
- El 10% de cada cuota va a la **reserva solidaria**. Si el administrador declara una inundación en un sector, cada comerciante de ese sector cobra una compensación fija de 0,002 AVAX.
- Si alguien no paga a tiempo, su garantía cubre la cuota (una sola vez).
- Al terminar, cada uno recupera su garantía restante y una parte de la reserva que no se usó.
- El administrador no participa en el pozo y no puede mover dinero. Las reglas quedan fijas al desplegar.

## Enlaces

| Qué | Dónde |
| --- | --- |
| Demo | https://pozo-sb-eight.vercel.app |
| Contrato (Avalanche Fuji, Chain ID 43113) | [`0x8f4837c107c2Bb62A2892933CB29f4e5D9E76590`](https://testnet.snowtrace.io/address/0x8f4837c107c2Bb62A2892933CB29f4e5D9E76590) |
| Transacción de creación (Success) | [`0xd5e57a…b575`](https://testnet.snowtrace.io/tx/0xd5e57a7af96afae09db288e5a37906c2fb268c74dbbedab52c4cf3f64295b575) |
| Administrador | [`0x28c2E6371aC3d9270Cc6f2C497d9e3Aaeec46395`](https://testnet.snowtrace.io/address/0x28c2E6371aC3d9270Cc6f2C497d9e3Aaeec46395) |

## Estructura

- `contracts/PozoSB.sol`: el contrato (Solidity 0.8, Hardhat 3 con viem).
- `ignition/modules/PozoSB.ts`: módulo de despliegue con los parámetros.
- `ignition/deployments/chain-43113/`: registro del despliegue en Fuji.
- `web/`: la página (Vite, TypeScript y viem) que conecta la wallet y usa el contrato.

## Correrlo localmente

Requiere Node.js 22 o superior y MetaMask con la red Avalanche Fuji (Chain ID 43113).

```bash
cd web
npm install
npm run dev
```

La dirección del contrato está en `web/src/config.ts` y se puede reemplazar con la variable `VITE_CONTRACT_ADDRESS`.

## Pruebas del contrato

```bash
npm install
npx hardhat test
```

17 pruebas automáticas en `test/PozoSB.ts`: unirse, rondas y cobro, garantía que cubre una cuota impaga, cierre del pozo, inundaciones y compensación.

## Desplegar tu propia copia

```bash
npm install
npx hardhat keystore set FUJI_PRIVATE_KEY
npx hardhat ignition deploy ignition/modules/PozoSB.ts --network fuji
```

Antes, cambia la dirección `admin` en `ignition/modules/PozoSB.ts` por la de tu cuenta. La clave privada queda en el almacén de Hardhat, fuera del repositorio. Usa siempre una wallet exclusiva de pruebas.

## Aviso

Prototipo no auditado. No usar con dinero real.
