import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const ADMIN_PIN = process.env.E2E_ADMIN_PIN || '2468';

/** PNG sólido válido de 1x1 píxel (sin dependencias externas). */
const VALID_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function trackErrors(page: Page, label: string): { errors: string[] } {
  const errors: string[] = [];
  page.on('pageerror', (err) => {
    errors.push(`[${label} pageerror] ${err.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignora el 401 intencional de la prueba de PIN incorrecto
      if (label === 'admin' && /401|Unauthorized|Failed to load resource.*401/i.test(text)) {
        return;
      }
      errors.push(`[${label} console.error] ${text}`);
    }
  });
  return { errors };
}

/**
 * Cierra la votación y resuelve lo que siga (revelación directa o desempate,
 * que en modo prueba puede surgir por azar si los bots empatan en el primer lugar).
 */
async function closeVotingAndReveal(aPage: Page, pPage: Page): Promise<void> {
  await aPage.getByRole('button', { name: 'Cerrar votación' }).click();
  const startTiebreak = aPage.getByRole('button', { name: 'Iniciar desempate' });
  const reveal = aPage.getByRole('button', { name: 'Revelar ganador' });
  // Espera a que el estado de "votación cerrada" llegue al panel antes de decidir.
  await expect(startTiebreak.or(reveal)).toBeVisible();
  if (await startTiebreak.isVisible()) {
    await startTiebreak.click();
    await aPage.getByRole('button', { name: 'Lanzar' }).click();
    const shared = aPage.getByRole('button', { name: 'Ganadores compartidos' });
    await expect(reveal.or(shared)).toBeVisible({ timeout: 25_000 });
    if (!(await reveal.isVisible())) {
      await shared.click();
    }
  }
  await expect(reveal).toBeVisible();
  await reveal.click();
  await expect(pPage.getByRole('heading', { name: 'Conteo de votos' })).toBeVisible({
    timeout: 10_000,
  });
  await aPage.getByRole('button', { name: 'Siguiente categoría' }).click();
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    metrics.scrollWidth,
    `${contextLabel}: scrollWidth (${metrics.scrollWidth}) > clientWidth (${metrics.clientWidth})`,
  ).toBeLessThanOrEqual(metrics.clientWidth + 1);
}

test.describe.serial('Flujo completo E2E de Premiación en la Finca', () => {
  let participantCtx: BrowserContext;
  let adminCtx: BrowserContext;
  let pPage: Page;
  let aPage: Page;
  let pErrors: { errors: string[] };
  let aErrors: { errors: string[] };

  test.beforeAll(async ({ browser }) => {
    participantCtx = await browser.newContext({
      viewport: { width: 360, height: 780 },
    });
    adminCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    pPage = await participantCtx.newPage();
    aPage = await adminCtx.newPage();
    pErrors = trackErrors(pPage, 'participant');
    aErrors = trackErrors(aPage, 'admin');
  });

  test.afterAll(async () => {
    await participantCtx?.close();
    await adminCtx?.close();
  });

  test('1. Registro móvil completo (nombre, edad, foto) y persistencia al recargar', async () => {
    await pPage.goto('/');
    await expect(pPage.getByRole('heading', { name: 'Premiación en la Finca' })).toBeVisible();
    await assertNoHorizontalOverflow(pPage, 'Bienvenida 360px');

    await pPage.getByRole('button', { name: 'Registrarme' }).click();

    // Paso 1: Nombre
    await expect(pPage.getByRole('heading', { name: '¿Cómo te llamas?' })).toBeVisible();
    await pPage.getByLabel('Nombre o apodo').fill('Camilo E2E');
    await assertNoHorizontalOverflow(pPage, 'Registro nombre 360px');
    await pPage.getByRole('button', { name: 'Siguiente' }).click();

    // Paso 2: Edad (22 -> grupo jóvenes, para probar elegibilidad y espera en mayores)
    await expect(pPage.getByRole('heading', { name: '¿Cuántos años tienes?' })).toBeVisible();
    await pPage.getByLabel('Edad exacta').fill('22');
    await assertNoHorizontalOverflow(pPage, 'Registro edad 360px');
    await pPage.getByRole('button', { name: 'Siguiente' }).click();

    // Paso 3: Foto
    await expect(pPage.getByRole('heading', { name: '¡Tu foto de gala!' })).toBeVisible();
    await pPage.locator('#reg-photo').setInputFiles({
      name: 'selfie.png',
      mimeType: 'image/png',
      buffer: VALID_PNG_BUFFER,
    });

    // Recorte: acercar y confirmar
    await pPage.getByLabel('Acercar').fill('1.5');
    await assertNoHorizontalOverflow(pPage, 'Registro recorte 360px');
    await pPage.getByRole('button', { name: 'Usar esta foto' }).click();

    await expect(pPage.getByAltText('Vista previa de tu foto')).toBeVisible();
    await expect(pPage.getByRole('button', { name: 'Repetir foto' })).toBeVisible();
    await assertNoHorizontalOverflow(pPage, 'Registro foto 360px');

    await pPage.getByRole('button', { name: 'Siguiente' }).click();

    // Paso 4 (opcional): Cántico de victoria
    await expect(pPage.getByRole('heading', { name: 'Tu cántico de victoria' })).toBeVisible();
    await assertNoHorizontalOverflow(pPage, 'Registro cántico 360px');
    await pPage.getByRole('button', { name: 'Omitir este paso y entrar' }).click();

    // Lobby
    await expect(
      pPage.getByRole('heading', { name: 'La premiación está por comenzar' }),
    ).toBeVisible();
    await expect(pPage.getByText('Camilo E2E').first()).toBeVisible();
    await assertNoHorizontalOverflow(pPage, 'Lobby 360px');

    // Persistencia al recargar (localStorage + cookie)
    await pPage.reload();
    await expect(
      pPage.getByRole('heading', { name: 'La premiación está por comenzar' }),
    ).toBeVisible();
    const tokenInStorage = await pPage.evaluate(() => localStorage.getItem('vot_token'));
    expect(tokenInStorage).toBeTruthy();
    expect(await pPage.evaluate(() => document.cookie)).toContain('vot_token=');
  });

  test('2. Admin: rechaza PIN incorrecto, entra con PIN correcto y crea bots', async () => {
    await aPage.goto('/admin');
    await expect(aPage.getByRole('heading', { name: 'Panel de control' })).toBeVisible();

    // PIN incorrecto
    await aPage.getByLabel('PIN de administración').fill('0000');
    await aPage.getByRole('button', { name: 'Entrar al panel' }).click();
    await expect(aPage.getByRole('alert')).toContainText(/PIN incorrecto/i);

    // PIN correcto
    await aPage.getByLabel('PIN de administración').fill(ADMIN_PIN);
    await aPage.getByRole('button', { name: 'Entrar al panel' }).click();
    await expect(aPage.getByRole('heading', { name: 'Lobby' })).toBeVisible();
    await expect(aPage.getByText('Modo prueba')).toBeVisible();

    // Crear 6 bots en la pestaña Personas
    await aPage.getByRole('button', { name: 'Personas' }).click();
    await expect(aPage.getByRole('heading', { name: 'Bots de prueba' })).toBeVisible();
    await aPage.getByLabel(/Cantidad/).fill('6');
    await aPage.getByRole('button', { name: 'Crear bots' }).click();

    // Participante real + 6 bots = 7 activos
    await expect(aPage.getByText('7 activos')).toBeVisible();
    await aPage.getByRole('button', { name: 'Control' }).click();
    await expect(aPage.getByRole('button', { name: 'Empezar encuesta' })).toBeVisible();
    await assertNoHorizontalOverflow(aPage, 'Admin Control escritorio');
  });

  test('3. Encuesta completa por el participante (3 categorías) y avance a premiación', async () => {
    await aPage.getByRole('button', { name: 'Empezar encuesta' }).click();
    await expect(pPage.getByText(/Categoría 1 de 3/i)).toBeVisible();
    await assertNoHorizontalOverflow(pPage, 'Encuesta 360px');

    // Completa las 3 categorías eligiendo 3 candidatos distintos en cada una
    const categoryNames = [
      'El / La alma de la fiesta',
      'El / La influencer',
      'El / La Piolín de WhatsApp',
    ];
    for (let i = 0; i < categoryNames.length; i++) {
      await expect(pPage.getByRole('heading', { name: categoryNames[i] })).toBeVisible();

      if (i === 0) {
        // El botón «?» abre la descripción de la categoría sin spoilear nada más.
        await pPage
          .getByRole('button', { name: 'Ver descripción de El / La alma de la fiesta' })
          .click();
        const descDialog = pPage.getByRole('dialog', { name: '¿Qué es esta categoría?' });
        await expect(descDialog).toBeVisible();
        await expect(
          descDialog.getByText(
            'Si no ha llegado, el ambiente no prende; donde entra, se arma la rumba.',
          ),
        ).toBeVisible();
        await descDialog.getByRole('button', { name: 'Entendido' }).click();
        await expect(descDialog).toHaveCount(0);
      }

      const candidateButtons = pPage.getByTestId('candidatos').getByRole('button');
      await expect(candidateButtons.first()).toBeVisible();
      await candidateButtons.nth(0).click();
      await candidateButtons.nth(1).click();
      await candidateButtons.nth(2).click();

      const confirmBtn = pPage.getByRole('button', { name: /Confirmar y seguir|Actualizar nominación/ });
      await expect(confirmBtn).toBeEnabled();
      await confirmBtn.click();
    }

    await expect(
      pPage.getByRole('heading', { name: 'Ya enviaste todas tus nominaciones' }),
    ).toBeVisible();
    await assertNoHorizontalOverflow(pPage, 'Encuesta completada 360px');

    // El juego de espera se abre, responde y se cierra
    await pPage.getByRole('button', { name: /Quién es/ }).click();
    const game = pPage.getByRole('dialog', { name: '¿Quién es?' });
    await expect(game).toBeVisible();
    await game.getByRole('button', { name: /Invitado/ }).first().click();
    await assertNoHorizontalOverflow(pPage, 'Juego de espera 360px');
    await game.getByRole('button', { name: 'Cerrar el juego' }).click();

    // En la encuesta no aparece uno mismo (se comprueba al editar respuestas)
    await pPage.getByRole('button', { name: 'Editar respuestas' }).click();
    await pPage
      .getByRole('button', { name: 'Editar El / La alma de la fiesta' })
      .click();
    await expect(pPage.getByTestId('candidatos').getByRole('button')).toHaveCount(6);

    // Espera a que los bots terminen la encuesta para tener finalistas en las 3 categorías
    await expect(aPage.getByText('7 / 7 completados')).toBeVisible({ timeout: 20_000 });

    await aPage.getByRole('button', { name: 'Cerrar encuesta' }).click();
    await expect(aPage.getByRole('heading', { name: 'Revisión' })).toBeVisible();
    await expect(
      pPage.getByRole('heading', { name: 'El jurado está revisando los votos…' }),
    ).toBeVisible();

    await aPage.getByRole('button', { name: 'Empezar premiación' }).click();
    await expect(aPage.getByRole('heading', { name: 'Presentación' })).toBeVisible();
    await expect(
      pPage.getByRole('heading', { name: 'El / La alma de la fiesta' }),
    ).toBeVisible();
  });

  test('4. Final 1 (todos): votación, confirmación, desempate forzado y revelación', async () => {
    // El admin revela a los finalistas uno por uno antes de abrir la votación.
    for (let i = 0; i < 8; i += 1) {
      const revealBtn = aPage.getByRole('button', { name: /Revelar finalista/ });
      if ((await revealBtn.count()) === 0) break;
      await revealBtn.click();
    }
    await aPage.getByRole('button', { name: 'Abrir votación' }).click();
    await expect(pPage.getByText('Votación en vivo')).toBeVisible();
    await assertNoHorizontalOverflow(pPage, 'Votación 360px');

    // Selecciona el primer finalista y confirma en el modal
    const ballotOptions = pPage.locator('button', { hasText: 'Tocar para elegir' });
    await expect(ballotOptions.first()).toBeVisible();
    await ballotOptions.first().click();

    await pPage.getByRole('button', { name: /^Votar por / }).click();

    await expect(pPage.getByRole('heading', { name: 'Voto registrado' })).toBeVisible();
    // Verifica que la lista de finalistas SIGUE visible y marca quién elegí
    await expect(pPage.getByText('Participantes de esta categoría')).toBeVisible();
    await expect(pPage.getByText('Tu voto', { exact: true })).toBeVisible();
    await expect(pPage.getByText('Elegiste a esta persona')).toBeVisible();

    // Espera a que los bots voten (o cierra cuando estén listos)
    await expect(aPage.getByText('7 / 7 votos')).toBeVisible({ timeout: 20_000 });
    await aPage.getByRole('button', { name: 'Cerrar votación' }).click();
    await expect(
      pPage.getByRole('heading', { name: 'Los votos están sellados…' }),
    ).toBeVisible();

    // Fuerza empate en modo prueba y lanza el desempate
    const forceTieBtn = aPage.getByRole('button', { name: 'Forzar empate' });
    await expect(forceTieBtn).toBeVisible();
    await forceTieBtn.click();

    const startTiebreakBtn = aPage.getByRole('button', { name: 'Iniciar desempate' });
    await expect(startTiebreakBtn).toBeVisible();
    await startTiebreakBtn.click();

    // Si no votó por ninguno de los empatados, debe poder elegir equipo ("Unirme")
    const joinBtn = pPage.getByRole('button', { name: 'Unirme' }).first();
    const alreadyInTeam = pPage.getByText('Tu equipo', { exact: true });
    await expect(joinBtn.or(alreadyInTeam)).toBeVisible();
    if (await joinBtn.isVisible()) {
      await joinBtn.click();
      await expect(alreadyInTeam).toBeVisible();
    }
    // Verifica que aparece la lista de integrantes (foto + nombre) bajo los equipos
    await expect(pPage.getByText('Camilo E2E (Tú)')).toBeVisible();
    await assertNoHorizontalOverflow(pPage, 'Desempate ready 360px');

    await aPage.getByRole('button', { name: 'Lanzar' }).click();
    await expect(pPage.getByText(/¡Prepárate/)).toBeVisible({ timeout: 5_000 });

    // Ventana activa (tras cuenta regresiva de 3 s): botón gigante ¡TOCA!
    const tapButton = pPage.getByRole('button', {
      name: 'Toca rápido para sumar puntos para tu equipo',
    });
    await expect(tapButton).toBeVisible({ timeout: 8_000 });
    await assertNoHorizontalOverflow(pPage, 'Desempate active 360px');
    for (let i = 0; i < 6; i++) {
      await tapButton.dispatchEvent('pointerdown', {
        isPrimary: true,
        pointerId: 1,
        pointerType: 'touch',
        clientX: 180,
        clientY: 420,
      });
    }
    await expect(pPage.getByText('Tus toques')).toBeVisible();

    // Espera el final de la ventana de 10 s y confirma que los resultados están ocultos (?) antes de revelar
    await expect(aPage.getByText(/· (Terminada|Resuelta)/)).toBeVisible({ timeout: 22_000 });
    await expect(pPage.getByText('Resultado oculto').first()).toBeVisible();

    const revealBtn = aPage.getByRole('button', { name: 'Revelar ganador' });
    const sharedBtn = aPage.getByRole('button', { name: 'Ganadores compartidos' });

    if (!(await revealBtn.isVisible())) {
      await expect(sharedBtn).toBeVisible();
      await sharedBtn.click();
      await expect(revealBtn).toBeVisible();
    }
    await revealBtn.click();

    await expect(
      pPage.getByText(/¡Tu equipo ganó!|Ganó el equipo rival|Ganador oficial|Ganadores compartidos/),
    ).toBeVisible({
      timeout: 10_000,
    });
    // Verifica que debajo de cada equipo aparece la lista de toques por jugador
    await expect(pPage.getByText('Toques por jugador').first()).toBeVisible();
    await expect(pPage.getByRole('heading', { name: 'Conteo de votos' })).toBeVisible();
    // Resumen del desempate ya NO se muestra a participantes
    await expect(pPage.getByRole('heading', { name: 'Resumen del desempate' })).toHaveCount(0);
    // En admin ya no queda botón redundante de "Revelar ganador"
    await expect(aPage.getByRole('button', { name: 'Revelar ganador' })).toHaveCount(0);
    await expect(aPage.getByRole('button', { name: 'Siguiente categoría' })).toBeVisible();
    await assertNoHorizontalOverflow(pPage, 'Revelación 360px');

    await aPage.getByRole('button', { name: 'Siguiente categoría' }).click();
  });

  test('5. Final 2 (jóvenes) y Final 3 (mayores: espera sin filtrar edades/grupos) hasta galería FIN', async () => {
    // Categoría jóvenes: participante (22 años) SÍ vota
    await expect(pPage.getByRole('heading', { name: 'El / La influencer' })).toBeVisible();
    await aPage.getByRole('button', { name: 'Abrir votación' }).click();

    const ballotOptions = pPage.locator('button', { hasText: 'Tocar para elegir' });
    await expect(ballotOptions.first()).toBeVisible();
    await ballotOptions.first().click();
    await pPage.getByRole('button', { name: /^Votar por / }).click();
    await expect(pPage.getByRole('heading', { name: 'Voto registrado' })).toBeVisible();
    // Verifica que la lista de finalistas SIGUE visible y marca quién elegí
    await expect(pPage.getByText('Participantes de esta categoría')).toBeVisible();
    await expect(pPage.getByText('Tu voto', { exact: true })).toBeVisible();
    await expect(pPage.getByText('Elegiste a esta persona')).toBeVisible();

    await closeVotingAndReveal(aPage, pPage);

    // Categoría mayores: participante (22 años) NO vota y ve mensaje sin edades/grupos
    await expect(
      pPage.getByRole('heading', { name: 'El / La Piolín de WhatsApp' }),
    ).toBeVisible();
    await aPage.getByRole('button', { name: 'Abrir votación' }).click();
    await expect(
      pPage.getByRole('heading', { name: 'Esta vez te toca esperar' }),
    ).toBeVisible();
    await assertNoHorizontalOverflow(pPage, 'Espera votación 360px');

    const bodyText = await pPage.locator('main').innerText();
    expect(bodyText.toLowerCase()).not.toContain('mayor');
    expect(bodyText.toLowerCase()).not.toContain('joven');
    expect(bodyText.toLowerCase()).not.toContain('jóven');
    expect(bodyText.toLowerCase()).not.toContain('edad');
    expect(bodyText).not.toMatch(/\b25\b|\b26\b/);

    await closeVotingAndReveal(aPage, pPage);

    // Galería final
    await expect(pPage.getByRole('heading', { name: 'Galería de ganadores' })).toBeVisible();
    await pPage.getByRole('button', { name: 'Crear imagen de recuerdo' }).click();
    await expect(pPage.getByAltText('Cartel de ganadores')).toBeVisible();
    await expect(
      pPage.getByRole('heading', { name: 'El / La alma de la fiesta' }),
    ).toBeVisible();
    await expect(pPage.getByRole('heading', { name: 'El / La influencer' })).toBeVisible();
    await expect(
      pPage.getByRole('heading', { name: 'El / La Piolín de WhatsApp' }),
    ).toBeVisible();
    await assertNoHorizontalOverflow(pPage, 'Galería final 360px');

    // Admin en FIN ve enlaces de exportación
    await expect(aPage.getByRole('link', { name: 'Exportar JSON' })).toBeVisible();
    await expect(aPage.getByRole('link', { name: 'Exportar CSV' })).toBeVisible();

    // Cero errores de consola / runtime en todo el recorrido
    expect(pErrors.errors, 'Errores en app participante').toEqual([]);
    expect(aErrors.errors, 'Errores en panel admin').toEqual([]);
  });
});
