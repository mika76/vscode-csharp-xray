import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import type * as vscode from 'vscode';
import { compareFrameworks, defaultCopy, findDiffering, groupDocuments, splitProjectLabel } from '../../grouping';
import { GeneratedDocument } from '../../model';

function doc(projectLabel: string, hintName: string, generatorType = 'Gen.SampleGenerator'): GeneratedDocument {
    // Only identity matters here; the tree never inspects the URI in these functions.
    const uri = { toString: () => `${projectLabel}/${hintName}` } as unknown as vscode.Uri;
    return { uri, projectKey: projectLabel, projectLabel, generatorAssembly: 'Gen', generatorType, hintName };
}

test('splitProjectLabel separates the framework', () => {
    assert.deepEqual(splitProjectLabel('Contoso.Gateway (net6.0)'), { name: 'Contoso.Gateway', framework: 'net6.0' });
    assert.deepEqual(splitProjectLabel('Sample (net10.0, Release)'), { name: 'Sample', framework: 'net10.0, Release' });
    assert.deepEqual(splitProjectLabel('Contoso.Tools'), { name: 'Contoso.Tools', framework: '' });
});

test('compareFrameworks sorts versions numerically', () => {
    assert.deepEqual(['net10.0', 'net6.0', 'net8.0', 'netstandard2.0'].sort(compareFrameworks),
        ['net6.0', 'net8.0', 'net10.0', 'netstandard2.0']);
});

test('a multi-targeting project becomes one project with each file once', () => {
    const groups = groupDocuments([
        doc('App (net8.0)', 'B.cs'),
        doc('App (net6.0)', 'A.cs'),
        doc('App (net8.0)', 'A.cs'),
        doc('App (net6.0)', 'B.cs'),
        doc('App (net8.0)', 'OnlyNet8.cs'),
        doc('Lib', 'C.cs'),
    ]);
    assert.deepEqual(groups.map(g => g.name), ['App', 'Lib']);
    const [app, lib] = groups;
    assert.deepEqual(app.frameworks, ['net6.0', 'net8.0']);
    assert.equal(app.fileCount, 3);
    const files = app.generators[0].files;
    assert.deepEqual(files.map(f => f.hintName), ['A.cs', 'B.cs', 'OnlyNet8.cs']);
    assert.deepEqual(files[0].copies.map(c => c.framework), ['net6.0', 'net8.0']);
    assert.deepEqual(files[2].copies.map(c => c.framework), ['net8.0']);
    assert.equal(defaultCopy(files[0]).framework, 'net8.0', 'the newest framework opens by default');
    assert.deepEqual(lib.frameworks, []);
});

test('files with the same hint name from different generators stay separate', () => {
    const [app] = groupDocuments([doc('App (net8.0)', 'X.cs', 'Gen.One'), doc('App (net8.0)', 'X.cs', 'Gen.Two')]);
    assert.equal(app.generators.length, 2);
    assert.equal(app.fileCount, 2);
});

test('findDiffering reports only files whose copies differ', async () => {
    const [app] = groupDocuments([
        doc('App (net6.0)', 'Same.cs'), doc('App (net8.0)', 'Same.cs'),
        doc('App (net6.0)', 'Diff.cs'), doc('App (net8.0)', 'Diff.cs'),
        doc('App (net8.0)', 'Single.cs'),
    ]);
    const texts: Record<string, string> = {
        'App (net6.0)/Same.cs': 'x', 'App (net8.0)/Same.cs': 'x',
        'App (net6.0)/Diff.cs': 'old', 'App (net8.0)/Diff.cs': 'new',
    };
    const read = async (d: GeneratedDocument) => {
        const text = texts[d.uri.toString()];
        if (text === undefined) {
            throw new Error(`unexpected read of ${d.uri.toString()}`);
        }
        return text;
    };
    const differing = await findDiffering(app.generators[0].files, read, 2);
    assert.deepEqual([...differing], [app.generators[0].files.find(f => f.hintName === 'Diff.cs')!.key]);
});

test('findDiffering treats an unreadable copy as different', async () => {
    const [app] = groupDocuments([doc('App (net6.0)', 'A.cs'), doc('App (net8.0)', 'A.cs')]);
    const differing = await findDiffering(app.generators[0].files, async () => { throw new Error('no'); });
    assert.equal(differing.size, 1);
});
