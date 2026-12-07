// Test-only ESM resolution hook; never intercept imports in application code.
let target, stub;
export function initialize(data) {
    target = data.target;
    stub = data.stub;
}
export async function resolve(specifier, context, nextResolve) {
    if (context.parentURL === target && ["./groups.js", "./newsletter.js"].includes(specifier)) {
        return {url: stub, shortCircuit: true};
    }
    return nextResolve(specifier, context);
}
