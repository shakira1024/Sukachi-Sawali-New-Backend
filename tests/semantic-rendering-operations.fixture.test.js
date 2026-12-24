'use strict';

const assert = require('node:assert/strict');
const cms = require('../../shared/cms-rendering');

const section = (id, order, active, parent = null) => ({ id, section_order: order, is_active: active, content: { widgets: [{ id: `widget-${id}`, source: 'heading', content: { heading: `Section ${id}` } }] }, advanced: { cmsSemantic: { schemaVersion: 1, sectionId: `section-${id}`, displayName: `Section ${id}`, role: `role-${id}`, layoutVariant: 'rich-text', parentSectionId: parent, renderMode: parent ? 'nested' : 'standalone', widgetOrder: [{ widgetId: `widget-${id}`, order: 1, role: 'title' }] } } });

const initial = [section(2, 2, 1), section(1, 1, 1), section(3, 3, 0, 'section-1')];
const mapped = cms.resolveSemanticMapping({ id: 800 }, initial);
assert.deepEqual(mapped.nodes.map((node) => node.section.id), [1, 2, 3], 'database section_order controls semantic order');
assert.equal(mapped.nodes.find((node) => node.section.id === 3).visible, false, 'hidden children remain hidden');

const moved = cms.resolveSemanticMapping({ id: 800 }, [section(2, 1, 1), section(1, 2, 1)]);
assert.deepEqual(moved.nodes.map((node) => node.section.id), [2, 1], 'move up/down changes renderer order without fixed positions');

const duplicate = section(4, 3, 1);
const withDuplicate = cms.resolveSemanticMapping({ id: 800 }, [section(1, 1, 1), section(2, 2, 1), duplicate]);
assert.equal(withDuplicate.nodes.length, 3, 'a duplicate section remains independently addressable by a new stable ID');
console.log('semantic rendering operation fixtures passed');
