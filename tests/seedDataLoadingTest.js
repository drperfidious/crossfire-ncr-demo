/*
    author:      Randy Duquette
    date:        2026-10-18
    title:       seedDataLoadingTest.js
    description: Test page for verifying NCR controller seed/load/create operations
*/

import { NCRController } from '../controllers/ncrController.js';

const STORAGE_KEY = 'crossfire-seed-test-ncrs';

const controller = new NCRController(STORAGE_KEY); // Make controller for test


// Page Elements
const seedButton = document.querySelector('#seed-button');
const loadButton = document.querySelector('#load-button');
const createButton = document.querySelector('#create-button');
const clearButton = document.querySelector('#clear-button');

const status = document.querySelector('#status');
const rows = document.querySelector('#ncr-rows');

// Event Listeners
seedButton.addEventListener('click', async () => {
  try {
    const seedRecords = await loadSeedJson();

    // Clear the test key first so every seed run starts clean.
    localStorage.removeItem(STORAGE_KEY);

    const records = controller.seed(seedRecords, { overwrite: true });
    render(records);

    setStatus(`Seeded ${records.length} NCR record(s) into localStorage.`);
  } catch (error) {
    console.error(error);
    setStatus(`Seed failed: ${error.message}`);
  }
});

loadButton.addEventListener('click', () => {
  try {
    const records = controller.load();
    render(records);
  } catch (error) {
    console.error(error);
    setStatus(`Load failed: ${error.message}`);
  }
});

createButton.addEventListener('click', () => {
  try {
    const created = controller.create({
      process: 'Seed test',
      supplier: 1,
      productionNumber: 'TEST-001',
      salesOrderNumber: 'TEST-SO-001',
      quantityReceived: 10,
      quantityDefective: 1,
      itemDescription: 'Test item',
      defectDescription: 'Test defect',
      qualityDate: new Date().toISOString().slice(0, 10),
      itemNonconforming: true,
      engineerNeeded: false
    });

    render(controller.getAll());
    setStatus(`Created NCR ${created.NCRNumber}.`);
  } catch (error) {
    console.error(error);
    setStatus(`Create failed: ${error.message}`);
  }
});

clearButton.addEventListener('click', () => {
  localStorage.removeItem(STORAGE_KEY);
  rows.replaceChildren();
  setStatus('Test storage cleared.');
});

// Functions

// Render the records in the table
function render(records) {
  rows.replaceChildren(); // This clears the table

  for (const ncr of records) {
    const row = document.createElement('tr'); // Make a new row for each NCR record

    // Populate info
    row.innerHTML = `
      <td>${ncr.NCRNumber}</td>
      <td>${ncr.process ?? ''}</td>
      <td>${ncr.itemDescription ?? ''}</td>
      <td>${ncr.defectDescription ?? ''}</td>
      <td>${ncr.CurrentStage}</td>
    `;
    rows.append(row);
  }

  setStatus(`Loaded ${records.length} NCR record(s).`); // Update status message
}

// Load JSON boilerplate adjusted for the seed data
async function loadSeedJson() {
  const response = await fetch('../json/ncr_seed_data.json');

  if (!response.ok) {
    throw new Error(`Seed request failed: HTTP ${response.status}`);
  }

  const json = await response.json();

  // The repository seed file is shaped as { ncr: [...] }.
  if (!Array.isArray(json.ncr)) {
    throw new TypeError('Expected ncr_seed_data.json to contain an "ncr" array.');
  }

  return json.ncr;
}

// Set the status message on the page
function setStatus(message) {
  status.textContent = message;
}