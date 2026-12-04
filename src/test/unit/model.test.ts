import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import type * as vscode from 'vscode';
import { groupBy, parseGeneratedFilePath, parseSourceGeneratedUri, shortTypeName } from '../../model';

/** Just the Uri fields the parsers read. */
function uri(parts: { scheme: string; authority?: string; path: string; query?: string }): vscode.Uri {
    return { authority: '', query: '', ...parts } as unknown as vscode.Uri;
}

test('parseSourceGeneratedUri reads project, generator and hint name', () => {
    // Shape produced by Roslyn's SourceGeneratedDocumentUri.Create
    const doc = parseSourceGeneratedUri(uri({
        scheme: 'roslyn-source-generated',
        authority: 'E7D5BCFA-E345-4029-9D12-3EDCD0FB0F6B',
        path: '/RegexGenerator.g.cs',
        query: 'documentId=8E4C0B71-4044-4247-BDD0-04AF4C9E1677&hintName=RegexGenerator.g.cs'
            + '&assemblyName=System.Text.RegularExpressions.Generator&assemblyVersion=10.0.0.0'
            + '&typeName=System.Text.RegularExpressions.Generator.RegexGenerator',
    }));
    if (!doc) { return assert.fail('not parsed'); }
    assert.equal(doc.projectKey, 'e7d5bcfa-e345-4029-9d12-3edcd0fb0f6b');
    assert.equal(doc.hintName, 'RegexGenerator.g.cs');
    assert.equal(doc.generatorAssembly, 'System.Text.RegularExpressions.Generator');
    assert.equal(doc.generatorType, 'System.Text.RegularExpressions.Generator.RegexGenerator');
});

test('parseSourceGeneratedUri decodes escaped hint names with folders', () => {
    const doc = parseSourceGeneratedUri(uri({
        scheme: 'roslyn-source-generated',
        authority: 'p',
        path: '/Views/Home.g.cs',
        query: 'hintName=Views%2FHome.g.cs&assemblyName=Gen&typeName=Gen.G',
    }));
    assert.equal(doc?.hintName, 'Views/Home.g.cs');
});

test('parseSourceGeneratedUri falls back to the path when the query is missing', () => {
    const doc = parseSourceGeneratedUri(uri({ scheme: 'roslyn-source-generated', authority: 'p', path: '/A.g.cs' }));
    assert.equal(doc?.hintName, 'A.g.cs');
    assert.equal(doc?.generatorAssembly, 'Unknown generator');
});

test('parseSourceGeneratedUri ignores other schemes', () => {
    assert.equal(parseSourceGeneratedUri(uri({ scheme: 'file', path: '/x/A.cs' })), undefined);
});

test('parseGeneratedFilePath reads the EmitCompilerGeneratedFiles layout', () => {
    const doc = parseGeneratedFilePath(uri({
        scheme: 'file',
        path: '/src/sample/Sample/obj/Debug/net10.0/generated/System.Text.Json.SourceGeneration/'
            + 'System.Text.Json.SourceGeneration.JsonSourceGenerator/SampleJsonContext.Person.g.cs',
    }));
    if (!doc) { return assert.fail('not parsed'); }
    assert.equal(doc.projectLabel, 'Sample (net10.0)');
    assert.equal(doc.generatorAssembly, 'System.Text.Json.SourceGeneration');
    assert.equal(doc.generatorType, 'System.Text.Json.SourceGeneration.JsonSourceGenerator');
    assert.equal(doc.hintName, 'SampleJsonContext.Person.g.cs');
});

test('parseGeneratedFilePath shows non-Debug configurations and keeps them apart', () => {
    const path = (config: string) => `/s/P/obj/${config}/net8.0/generated/Gen/Gen.G/A.g.cs`;
    const debug = parseGeneratedFilePath(uri({ scheme: 'file', path: path('Debug') }));
    const release = parseGeneratedFilePath(uri({ scheme: 'file', path: path('Release') }));
    assert.equal(release?.projectLabel, 'P (net8.0, Release)');
    assert.notEqual(debug?.projectKey, release?.projectKey);
});

test('parseGeneratedFilePath keeps sub-folders in the hint name', () => {
    const doc = parseGeneratedFilePath(uri({ scheme: 'file', path: '/s/P/obj/Debug/net8.0/generated/Gen/Gen.G/Views/Home.g.cs' }));
    assert.equal(doc?.hintName, 'Views/Home.g.cs');
});

test('parseGeneratedFilePath ignores other obj files', () => {
    assert.equal(parseGeneratedFilePath(uri({ scheme: 'file', path: '/s/P/obj/Debug/net8.0/P.AssemblyInfo.cs' })), undefined);
});

test('shortTypeName keeps the last segment', () => {
    assert.equal(shortTypeName('A.B.RegexGenerator'), 'RegexGenerator');
    assert.equal(shortTypeName('NoNamespace'), 'NoNamespace');
});

test('groupBy keeps first-seen order', () => {
    assert.deepEqual(groupBy(['b1', 'a1', 'b2'], s => s[0]), [['b', ['b1', 'b2']], ['a', ['a1']]]);
});
