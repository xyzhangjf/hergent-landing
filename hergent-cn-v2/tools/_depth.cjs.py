import re
p='src/pages/Forecast.vue'
lines=open(p).read().split('\n')
start=None
for i,l in enumerate(lines):
    if l.strip()=='<template>':
        start=i; break
stack=[]
targets={729:'grid-area(edit)',1980:'edit-hint',1361:'edit-summary',2001:'kbd-help',439:'grid-area(readonly)',737:'badge1',870:'edit-grid-wrap',888:'edit-tbl'}
for i in range(start,len(lines)):
    l=lines[i]
    opens=len(re.findall(r'<div\b',l))
    closes=len(re.findall(r'</div>',l))
    if (i+1) in targets:
        parent=stack[-1] if stack else None
        pt = lines[parent-1].strip()[:80] if parent else None
        print(f"{targets[i+1]} line {i+1}: depth={len(stack)} parent_div_opened_at={parent} parent_tag={pt}")
    for _ in range(opens):
        stack.append(i+1)
    for _ in range(closes):
        if stack: stack.pop()
print('unclosed at end:', len(stack))
