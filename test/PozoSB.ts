import { network } from "hardhat";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseEther } from "viem";

// Mismos parámetros que la demo (ignition/modules/PozoSB.ts)
const CUOTA = parseEther("0.01");
const MAX_MIEMBROS = 3n;
const DURACION = 120n; // segundos
const RESERVA_BPS = 1000n; // 10%
const COMPENSACION = parseEther("0.002");

const ABIERTO = 0;
const ACTIVO = 1;
const FINALIZADO = 2;

describe("PozoSB", async function () {
  const { viem, networkHelpers } = await network.create();
  const [admin, ana, beto, carla, intruso] = await viem.getWalletClients();

  async function desplegar() {
    const pozo = await viem.deployContract("PozoSB", [
      admin.account.address,
      CUOTA,
      MAX_MIEMBROS,
      DURACION,
      RESERVA_BPS,
      COMPENSACION,
    ]);
    return { pozo };
  }

  // Los 3 comerciantes se unen y el pozo queda activo (ronda 0 en curso).
  async function pozoActivo() {
    const { pozo } = await desplegar();
    await pozo.write.unirse(["Av. Colón"], { account: ana.account, value: 2n * CUOTA });
    await pozo.write.unirse(["La Divisa"], { account: beto.account, value: 2n * CUOTA });
    await pozo.write.unirse(["Av. Colón"], { account: carla.account, value: 2n * CUOTA });
    return { pozo };
  }

  describe("despliegue", function () {
    it("guarda las reglas y parte abierto", async function () {
      const { pozo } = await networkHelpers.loadFixture(desplegar);
      assert.equal((await pozo.read.admin()).toLowerCase(), admin.account.address.toLowerCase());
      assert.equal(await pozo.read.cuota(), CUOTA);
      assert.equal(await pozo.read.maxMiembros(), MAX_MIEMBROS);
      assert.equal(await pozo.read.reservaBps(), RESERVA_BPS);
      assert.equal(await pozo.read.compensacion(), COMPENSACION);
      assert.equal(await pozo.read.estado(), ABIERTO);
    });

    it("rechaza parámetros inválidos", async function () {
      await assert.rejects(
        viem.deployContract("PozoSB", [admin.account.address, 0n, 3n, 120n, 1000n, 0n]),
      );
      await assert.rejects(
        viem.deployContract("PozoSB", [admin.account.address, CUOTA, 1n, 120n, 1000n, 0n]),
      );
      await assert.rejects(
        viem.deployContract("PozoSB", [admin.account.address, CUOTA, 3n, 120n, 10_000n, 0n]),
      );
    });
  });

  describe("unirse", function () {
    it("exige exactamente 2 cuotas", async function () {
      const { pozo } = await networkHelpers.loadFixture(desplegar);
      await viem.assertions.revertWithCustomError(
        pozo.write.unirse(["Centro"], { account: ana.account, value: CUOTA }),
        pozo,
        "MontoIncorrecto",
      );
    });

    it("rechaza al administrador, sectores vacíos y repetidos", async function () {
      const { pozo } = await networkHelpers.loadFixture(desplegar);
      await viem.assertions.revertWithCustomError(
        pozo.write.unirse(["Centro"], { account: admin.account, value: 2n * CUOTA }),
        pozo,
        "AdminNoPuedeSerMiembro",
      );
      await viem.assertions.revertWithCustomError(
        pozo.write.unirse([""], { account: ana.account, value: 2n * CUOTA }),
        pozo,
        "SectorInvalido",
      );
      await pozo.write.unirse(["Centro"], { account: ana.account, value: 2n * CUOTA });
      await viem.assertions.revertWithCustomError(
        pozo.write.unirse(["Centro"], { account: ana.account, value: 2n * CUOTA }),
        pozo,
        "YaEsMiembro",
      );
    });

    it("registra al miembro y emite el evento", async function () {
      const { pozo } = await networkHelpers.loadFixture(desplegar);
      await viem.assertions.emit(
        pozo.write.unirse(["Centro"], { account: ana.account, value: 2n * CUOTA }),
        pozo,
        "MiembroSeUnio",
      );
      assert.equal(await pozo.read.esMiembro([ana.account.address]), true);
      assert.equal(await pozo.read.garantia([ana.account.address]), CUOTA);
      assert.equal(await pozo.read.cantidadMiembros(), 1n);
    });

    it("se activa al entrar el último miembro", async function () {
      const { pozo } = await networkHelpers.loadFixture(pozoActivo);
      assert.equal(await pozo.read.estado(), ACTIVO);
      assert.equal(await pozo.read.rondaActual(), 0n);
      assert.equal(
        (await pozo.read.beneficiarioActual()).toLowerCase(),
        ana.account.address.toLowerCase(),
      );
    });

    it("no admite más miembros cuando ya está activo", async function () {
      const { pozo } = await networkHelpers.loadFixture(pozoActivo);
      await viem.assertions.revertWithCustomError(
        pozo.write.unirse(["Centro"], { account: intruso.account, value: 2n * CUOTA }),
        pozo,
        "EstadoIncorrecto",
      );
    });
  });

  describe("rondas y cobro", function () {
    it("no deja cobrar antes de que todos paguen o venza el plazo", async function () {
      const { pozo } = await networkHelpers.loadFixture(pozoActivo);
      // Ronda 0: todos ya pagaron al unirse, así que se puede cobrar.
      // Ronda 1: falta que paguen, no se puede cobrar todavía.
      await pozo.write.cobrarTurno();
      await viem.assertions.revertWithCustomError(
        pozo.write.cobrarTurno(),
        pozo,
        "TodaviaNoSePuedeCobrar",
      );
    });

    it("paga el pozo al beneficiario y separa la reserva", async function () {
      const { pozo } = await networkHelpers.loadFixture(pozoActivo);
      // 3 cuotas de 0,01 -> 10% a reserva (0,003) y 0,027 al beneficiario.
      await viem.assertions.balancesHaveChanged(pozo.write.cobrarTurno(), [{ address: ana.account.address, amount: parseEther("0.027") }]);
      assert.equal(await pozo.read.reserva(), parseEther("0.003"));
      assert.equal(await pozo.read.rondaActual(), 1n);
    });

    it("rechaza pagar dos veces o con monto incorrecto", async function () {
      const { pozo } = await networkHelpers.loadFixture(pozoActivo);
      await pozo.write.cobrarTurno();
      await viem.assertions.revertWithCustomError(
        pozo.write.pagarCuota({ account: ana.account, value: CUOTA - 1n }),
        pozo,
        "MontoIncorrecto",
      );
      await pozo.write.pagarCuota({ account: ana.account, value: CUOTA });
      await viem.assertions.revertWithCustomError(
        pozo.write.pagarCuota({ account: ana.account, value: CUOTA }),
        pozo,
        "YaPago",
      );
    });

    it("solo los miembros pueden pagar", async function () {
      const { pozo } = await networkHelpers.loadFixture(pozoActivo);
      await viem.assertions.revertWithCustomError(
        pozo.write.pagarCuota({ account: intruso.account, value: CUOTA }),
        pozo,
        "NoEsMiembro",
      );
    });

    it("si alguien no paga, su garantía cubre la cuota una sola vez", async function () {
      const { pozo } = await networkHelpers.loadFixture(pozoActivo);
      await pozo.write.cobrarTurno(); // ronda 0 -> Ana
      // Ronda 1: Ana y Beto pagan, Carla no.
      await pozo.write.pagarCuota({ account: ana.account, value: CUOTA });
      await pozo.write.pagarCuota({ account: beto.account, value: CUOTA });
      await networkHelpers.time.increase(Number(DURACION) + 1);

      await viem.assertions.emit(pozo.write.cobrarTurno(), pozo, "GarantiaUsada");
      assert.equal(await pozo.read.garantia([carla.account.address]), 0n);
      // Beto cobra la ronda 1 con las 3 cuotas completas.
      assert.equal(await pozo.read.rondaActual(), 2n);

      // Ronda 2: Carla vuelve a no pagar y ya no tiene garantía que la cubra.
      await pozo.write.pagarCuota({ account: ana.account, value: CUOTA });
      await pozo.write.pagarCuota({ account: beto.account, value: CUOTA });
      await networkHelpers.time.increase(Number(DURACION) + 1);
      // Solo 2 cuotas válidas: 2 * 0,009 = 0,018
      await viem.assertions.balancesHaveChanged(pozo.write.cobrarTurno(), [
        { address: carla.account.address, amount: parseEther("0.018") },
      ]);
    });

    it("termina tras la última ronda y devuelve garantías con la reserva", async function () {
      const { pozo } = await networkHelpers.loadFixture(pozoActivo);
      await pozo.write.cobrarTurno(); // ronda 0
      for (const r of [1, 2]) {
        for (const m of [ana, beto, carla]) {
          await pozo.write.pagarCuota({ account: m.account, value: CUOTA });
        }
        await pozo.write.cobrarTurno();
        assert.equal(await pozo.read.rondaActual(), BigInt(r + 1));
      }
      assert.equal(await pozo.read.estado(), FINALIZADO);
      assert.equal(await pozo.read.reservaAlCierre(), parseEther("0.009"));

      // Garantía (0,01) + 1/3 de la reserva (0,003) = 0,013 para cada uno.
      await viem.assertions.balancesHaveChanged(
        pozo.write.recuperarGarantia({ account: ana.account }),
        [{ address: ana.account.address, amount: parseEther("0.013") }],
      );
      await pozo.write.recuperarGarantia({ account: beto.account });
      await pozo.write.recuperarGarantia({ account: carla.account });

      await viem.assertions.revertWithCustomError(
        pozo.write.recuperarGarantia({ account: ana.account }),
        pozo,
        "YaPago",
      );
      // El contrato queda sin fondos: todo el dinero se repartió.
      const publicClient = await viem.getPublicClient();
      assert.equal(await publicClient.getBalance({ address: pozo.address }), 0n);
    });
  });

  describe("inundaciones y reserva solidaria", function () {
    it("solo el administrador puede declarar una inundación", async function () {
      const { pozo } = await networkHelpers.loadFixture(pozoActivo);
      await viem.assertions.revertWithCustomError(
        pozo.write.declararInundacion(["Av. Colón"], { account: ana.account }),
        pozo,
        "SoloAdmin",
      );
      await viem.assertions.emit(
        pozo.write.declararInundacion(["Av. Colón"], { account: admin.account }),
        pozo,
        "InundacionDeclarada",
      );
      assert.equal(await pozo.read.cantidadInundaciones(), 1n);
    });

    it("compensa solo a los miembros del sector afectado, una vez", async function () {
      const { pozo } = await networkHelpers.loadFixture(pozoActivo);
      await pozo.write.cobrarTurno(); // la reserva pasa a 0,003
      await pozo.write.declararInundacion(["Av. Colón"], { account: admin.account });

      await viem.assertions.balancesHaveChanged(
        pozo.write.reclamarCompensacion([0n], { account: ana.account }),
        [{ address: ana.account.address, amount: COMPENSACION }],
      );
      assert.equal(await pozo.read.reserva(), parseEther("0.003") - COMPENSACION);

      // Beto es de otro sector.
      await viem.assertions.revertWithCustomError(
        pozo.write.reclamarCompensacion([0n], { account: beto.account }),
        pozo,
        "SectorNoAfectado",
      );
      // Ana no puede reclamar dos veces.
      await viem.assertions.revertWithCustomError(
        pozo.write.reclamarCompensacion([0n], { account: ana.account }),
        pozo,
        "YaReclamo",
      );
      // Carla, también de Av. Colón, sí puede.
      await pozo.write.reclamarCompensacion([0n], { account: carla.account });
    });

    it("no paga compensación si la reserva está vacía", async function () {
      const { pozo } = await networkHelpers.loadFixture(pozoActivo);
      // Antes de la primera ronda cobrada, la reserva es 0.
      await pozo.write.declararInundacion(["Av. Colón"], { account: admin.account });
      await viem.assertions.revertWithCustomError(
        pozo.write.reclamarCompensacion([0n], { account: ana.account }),
        pozo,
        "ReservaVacia",
      );
    });

    it("rechaza reclamar una inundación que no existe", async function () {
      const { pozo } = await networkHelpers.loadFixture(pozoActivo);
      await viem.assertions.revertWithCustomError(
        pozo.write.reclamarCompensacion([5n], { account: ana.account }),
        pozo,
        "InundacionInexistente",
      );
    });
  });
});
