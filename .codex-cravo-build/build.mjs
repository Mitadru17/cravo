import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Presentation, PresentationFile } from '@oai/artifact-tool';

const here = path.dirname(fileURLToPath(import.meta.url));
const p = Presentation.create({slideSize: {width: 1280, height: 720}});
const C = { paper:'#F9F5EF', white:'#FFFDF8', dark:'#173F3C', ink:'#182523', muted:'#526764',
  teal:'#2B7A78', sage:'#D9E8E2', line:'#C8D6CE', gold:'#E7C15A', pale:'#F4E8C5', brown:'#765537' };
const font = 'Inter';
const refs = [
  'https://doi.org/10.1145/1719970.1720021',
  'https://link.springer.com/chapter/10.1007/978-1-4899-7637-6_6',
  'https://link.springer.com/chapter/10.1007/978-1-4899-7637-6_5',
  'https://pmc.ncbi.nlm.nih.gov/articles/PMC7050783/',
  'https://www.nin.res.in/ebooks/IFCT2017.pdf',
  'https://www.nin.res.in/dietaryguidelines/pdfjs/locale/DGI07052024P.pdf',
  'https://www.swiggy.com/corporate/our-business/',
  'https://support.myfitnesspal.com/hc/en-us/articles/34603055097869-How-to-use-the-Meal-Planner',
  'https://help.eatthismuch.com/help/what-do-i-get-for-creating-an-account',
  'https://support.myfitnesspal.com/hc/en-us/articles/34347930588557-Premium'
];
const src = 'Project context: Cravo Phase 2 Mini Project Synopsis, supplied by the project team.';
const noLine = {fill:'none',width:0};
const pos = (left,top,width,height) => ({left,top,width,height});
function shape(s, geometry, x,y,w,h,fill='none',stroke='none',name) {
  return s.shapes.add({name,geometry,position:pos(x,y,w,h),fill,line:stroke==='none'?noLine:{fill:stroke,width:1.4}});
}
function txt(s, value,x,y,w,h,o={}) {
  const el = shape(s,'textbox',x,y,w,h);
  el.text = value;
  el.text.style = {typeface:o.font??font,fontSize:o.size??23,bold:o.bold??false,color:o.color??C.ink,
    alignment:o.align??'left',verticalAlignment:o.valign??'top',wrap:o.wrap??'square',autoFit:'none',insets:0};
  if(o.link) el.text.get(value).link = {uri:o.link,isExternal:true};
  return el;
}
function rule(s,x,y,w,color=C.line) {shape(s,'rect',x,y,w,1,color);}
function foot(s,i,dark=false) {
  const col=dark?'#C3D9D1':C.muted;
  rule(s,64,665,1152,dark?'#52736A':C.line);
  txt(s,'CRAVO  /  JSSATEB COMPUTER SCIENCE AND ENGINEERING',64,676,775,20,{size:11,bold:true,color:col});
  txt(s,String(i).padStart(2,'0')+' / 24',1110,676,106,20,{size:12,bold:true,color:col,align:'right'});
}
function notes(s,body,ids=[]) {
  s.speakerNotes.text = body + '\n\n' + src + (ids.length ? '\n' + ids.map(i=>'['+i+'] '+refs[i-1]).join('\n') : '');
}
function page(section,title,sub='',dark=false) {
  const s=p.slides.add(), i=p.slides.items.length;
  s.background.fill=dark? C.dark:C.paper;
  txt(s,section.toUpperCase(),64,42,1152,18,{size:12,bold:true,color:dark?C.gold:C.teal});
  txt(s,title,64,69,1152,70,{size:49,bold:true,color:dark?C.white:C.dark});
  if (sub) txt(s,sub,66,142,1148,58,{size:21,color:dark?'#D9E8E2':C.muted});
  foot(s,i,dark);
  return s;
}
function label(s,value,x,y,w,dark=false) {
  return txt(s,value.toUpperCase(),x,y,w,22,{size:14,bold:true,color:dark?C.gold:C.teal});
}
function pairs(s,rows,x,y,w,step=91,dark=false) {
  rows.forEach(([h,v],i)=>{
    const at=y+i*step;
    if(i)rule(s,x,at-10,w,dark?'#52736A':C.line);
    txt(s,h,x,at,w,32,{size:23,bold:true,color:dark?C.white:C.dark});
    txt(s,v,x,at+34,w,step-35,{size:19,color:dark?C.sage:C.ink});
  });
}
function band(s,value,y=604,dark=false) {
  shape(s,'rect',64,y,1152,43,dark?'#28534F':C.sage);
  txt(s,value,79,y+3,1122,37,{size:17,bold:true,color:dark?C.white:C.dark,valign:'middle'});
}
function caption(s,value,y=624) {
  txt(s,value,66,y,1150,27,{size:15,bold:true,color:C.muted});
}
function table(s,values,x,y,widths,heights,{size=19,header=16}={}) {
  const sum = a=>a.reduce((x,y)=>x+y,0);
  const t=s.tables.add({rows:values.length,columns:widths.length,left:x,top:y,width:sum(widths),
    height:sum(heights),columnWidths:widths,values});
  t.styleOptions={headerRow:false,bandedRows:false,firstColumn:false};
  t.borders.assign({style:'solid',fill:C.line,width:1});
  values.forEach((r,i)=>{
    t.rows[i].height=heights[i];
    const range=t.cells.block({row:i,column:0,rowCount:1,columnCount:widths.length});
    range.assign({fill:i===0?C.dark:i%2?C.white:'#EFF4EE',
      textStyle:{typeface:font,fontSize:i===0?header:size,color:i===0?C.white:C.ink,bold:i===0},
      margins:{left:12,right:12,top:8,bottom:8},anchor:'middle'});
    if(i)t.getCell(i,0).text.bold=true;
  });
  return t;
}
function node(s,title,x,y,w,h,{fill=C.sage,stroke=C.teal,size=19,color=C.dark,geometry='rect'}={}) {
  const n=shape(s,geometry,x,y,w,h,fill,stroke,title.replaceAll('\n',' '));
  n.text=title;
  n.text.style={typeface:font,fontSize:size,bold:true,color,alignment:'center',verticalAlignment:'middle',
    autoFit:'none',wrap:'square',insets:{left:6,right:6,top:2,bottom:2}};
  return n;
}
function connect(s,a,b,fromSide='right',toSide='left',{arrow=true,kind='straight',dashed=false}={}) {
  return s.shapes.connect(a,b,{kind,fromSide,toSide,line:{style:dashed?'dashed':'solid',fill:C.teal,width:1.7},
    ...(arrow?{tail:{type:'triangle',width:'med',length:'med'}}:{})});
}
function picture(s,bytes,alt,x,y,w,h) {
  s.images.add({blob:bytes,contentType:'image/jpeg',alt,fit:'cover',position:pos(x,y,w,h)});
}
const cover=await fs.readFile(path.join(here,'image.jpeg'));
const kitchen=await fs.readFile(path.join(here,'image2.jpeg'));

// 01 — Cover
{
  const s=p.slides.add();s.background.fill=C.dark;
  picture(s,cover,'Illustrative Indian meal of rice, dal and vegetables',776,0,504,720);
  txt(s,'JSS ACADEMY OF TECHNICAL EDUCATION, BENGALURU',64,49,665,24,{size:15,bold:true,color:C.sage});
  txt(s,'Department of Computer Science and Engineering',64,78,665,27,{size:18,color:C.sage});
  rule(s,64,122,651,'#52736A');
  txt(s,'PHASE 2 MINI PROJECT EVALUATION  /  2026–2027',64,149,670,25,{size:15,bold:true,color:C.gold});
  txt(s,'Cravo',58,179,657,112,{size:99,bold:true,color:C.white});
  txt(s,'Your Smart Meal Companion',64,302,662,48,{size:33,color:C.white});
  rule(s,64,380,651,'#52736A');
  label(s,'Project team',64,405,600,true);
  const members=[['Vishal Bisht','1JS24CS185'],['Nishant Mohan Prasad','1JS24CS121'],
    ['Mitadru Roy','1JS24CS108'],['Kifayat Saleem','1JS24CS086']];
  members.forEach(([name,id],i)=>{
    const x=64+(i%2)*330,y=438+Math.floor(i/2)*67;
    txt(s,name,x,y,322,27,{size:21,bold:true,color:C.white});
    txt(s,id,x,y+27,322,23,{size:17,color:C.sage});
  });
  rule(s,64,576,651,'#52736A');
  label(s,'Project guide',64,594,625,true);
  txt(s,'Dr. Niranjan C Kundur',64,622,625,32,{size:24,bold:true,color:C.white});
  notes(s,'Phase 2 mini project evaluation for the 2026–2027 academic year. The cover image is illustrative and comes from the supplied Cravo evaluation deck.');
}

// 02 — Abstract
{
  const s=page('Synopsis','Abstract');
  txt(s,'Cravo helps people living independently in India decide what to eat when their food budget, available cooking equipment and time are limited.',65,166,1137,68,{size:28,bold:true,color:C.dark});
  pairs(s,[
    ['Proposed approach','A daily check-in and an INR food ledger provide context. The engine retrieves structured meals, filters by budget, diet, allergens, equipment and time, then ranks the feasible candidates.'],
    ['Proposed stack','React and TypeScript provide the interface, FastAPI runs the application logic, and PostgreSQL stores the catalog and user records. An optional language model explains approved recommendations.'],
    ['Phase 2 contribution','Phase 1 defined the audience and three meal categories. Phase 2 specifies the architecture, recommendation heuristic, budget arithmetic, relational schema and evaluation protocol.']
  ],65,257,1136,100);
  band(s,'Expected outcome  ·  A user can choose and log a feasible meal or see why the available options fall short.');
  notes(s,'The initial audience includes students, hostel and paying-guest residents, people living alone, and early-career IT professionals. Cravo will show an estimated cost and projected balance before selection. A confirmed expense updates the balance. The evaluation will measure feasibility, cost error, latency and usability. The supplied evidence establishes design work.');
}

// 03 — Introduction
{
  const s=page('01 / Introduction','Meal decisions in the Indian context');
  picture(s,kitchen,'Illustration of a compact kitchenette with basic cooking equipment',64,177,540,342);
  caption(s,'Illustrative kitchenette',531);
  label(s,'Intended users',646,180,550);
  pairs(s,[
    ['College students','Fixed allowances and changing class or exam schedules.'],
    ['Hostel and PG residents','Limited equipment and variable mess availability.'],
    ['People living independently','Small kitchens, shared equipment or limited cooking experience.'],
    ['Early-career IT professionals','Irregular working hours and limited preparation time.']
  ],646,214,560,90);
  band(s,'Initial scope  ·  Indian ingredients and meals, city-based estimates, and food budgets in INR.');
  notes(s,'The user groups and constraints are project motivation. The kitchenette illustration comes from the supplied evaluation deck.');
}

// 04 — Problem
{
  const s=page('02 / Problem statement','Constraints on a single meal decision',
    'What can a user eat now with the money, time, ingredients and equipment available today?');
  table(s,[['Constraint','Decision the user faces','Input Cravo proposes to use'],
    ['Financial','Can I afford this after the expenses I already recorded?','Remaining balance, daily cap and dated city prices'],
    ['Diet and nutrition','Does it fit my dietary exclusions and nutrition goal?','Ingredient and allergen records, serving estimates and goal'],
    ['Practical','Can I make or obtain it with my tools and time?','Equipment, preparation limit, pantry and acquisition mode'],
    ['Daily context','What fits my schedule and what I have eaten today?','Optional check-in, meal history and mess availability']],
    64,211,[195,455,502],[44,72,72,72,72],{size:21});
  band(s,'The recommendation must satisfy the applicable constraints together before Cravo ranks it.');
  notes(s,'These are design requirements motivated by the supplied problem statement. Illustrative conditions include end-of-month budget pressure, exam periods, long shifts and inconsistent mess access.');
}

// 05 — Objectives
{
  const s=page('03 / Objectives','Project objectives');
  label(s,'Recommendation and data',64,176,540);
  label(s,'Budgeting and evaluation',660,176,540);
  pairs(s,[
    ['Find feasible meals','Enforce cost, diet, allergens, equipment and strict preparation limits.'],
    ['Rank feasible choices','Combine goal, preference and check-in signals and return up to three distinct options.'],
    ['Maintain meal history','Record servings, estimated nutrients, feedback and actual spending where confirmed.']
  ],64,214,530,110);
  pairs(s,[
    ['Recalculate the food allowance','Use confirmed ledger entries to derive the remaining balance and the daily allowance.'],
    ['Support the full mobile workflow','Test check-in, selection and expense confirmation on mobile and by keyboard.'],
    ['Measure recommendation quality','Measure compliance, cost error, latency, acceptance and task completion.']
  ],660,214,540,110);
  notes(s,'The three categories are super-budget, balanced and quick. The evaluation uses fixture-based acceptance checks followed by scripted usability tasks when an end-to-end prototype is available.');
}

// 06–07 — Literature tables
{
  const s=page('04 / Literature survey','Recipe, context and constraint methods',
    'Three works inform how Cravo retrieves, filters and personalizes meal candidates.');
  table(s,[['Sl. No.','Author(s) & Year','Paper / Work Title','Method / Key Findings','Limitation / Relevance'],
    ['1','Freyne and Berkovsky\n2010 [1]','Intelligent Food Planning: Personalized Recipe Recommendation','Compared recipe recommenders. Models using ingredient preferences performed well in the study.','Preliminary recipe-ranking study. Cravo adds cost and equipment checks.'],
    ['2','Adomavicius and Tuzhilin\n2015 [2]','Context-Aware Recommender Systems','Reviews context pre-filtering, post-filtering and contextual modelling.','General framework. Cravo defines meal-time context from the daily check-in.'],
    ['3','Felfernig et al.\n2015 [3]','Constraint-Based Recommender Systems','Surveys knowledge-based recommenders that use explicit constraints.','Requires domain knowledge. Cravo encodes diet, allergens, tools and time.']],
    64,213,[72,201,259,296,324],[53,108,108,108],{size:18,header:16});
  notes(s,'[1] Author-hosted paper: https://shlomo-berkovsky.github.io/files/pdf/IUI10b.pdf. Freyne and Berkovsky used a preliminary offline analysis of recipe ratings from an initial study. [2] distinguishes canonical pathways for contextual recommendation. [3] reviews constraint knowledge and tooling. Cravo’s adaptations are proposed design decisions.',[1,2,3]);
}
{
  const s=page('04 / Literature survey','Food affordability and Indian nutrition data',
    'Three sources inform cost estimation, nutrient calculations and general dietary goals.');
  table(s,[['Sl. No.','Author(s) & Year','Paper / Work Title','Method / Key Findings','Limitation / Relevance'],
    ['4','Deptford et al.\n2017 [4]','Cost of the Diet: a method and software to calculate the lowest cost of meeting recommended intakes of energy and nutrients from local foods','Uses linear programming and market-survey prices to estimate least-cost diets meeting nutrient constraints.','Works at diet level and depends on price coverage. Cravo applies a meal-level ranking heuristic.'],
    ['5','Longvah et al.\n2017 [5]','Indian Food Composition Tables 2017','Contains analytical nutrient composition values for Indian foods per 100 g edible portion.','Match food form and scale by edible quantity and recipe yield.'],
    ['6','ICMR–NIN Expert Committee\n2024 [6]','Dietary Guidelines for Indians','Provides food-based guidance for the Indian population.','Use for broad nutrition goals. Individualized clinical guidance is outside project scope.']],
    64,213,[72,201,259,296,324],[53,137,91,91],{size:18,header:16});
  notes(s,'IFCT is used as an ingredient-composition reference. Its per-100-g values require food-state matching, unit conversion and serving-yield calculations. The dietary guidelines inform nutrition goals at a general level. Cost of the Diet models dietary adequacy across combinations of foods and supplies a precedent for explicit local-price inputs.',[4,5,6]);
}

// 08 — Existing system
{
  const s=page('05 / Existing and proposed systems','Existing systems and research gap',
    'The comparison uses capabilities documented by each service.');
  table(s,[['Service','Planning or acquisition','Budget or prices','Diet and practical context'],
    ['Swiggy / Instamart [7]','Restaurant discovery and ordering, plus grocery shopping','Vendor menus and grocery catalog listings','Context centres on the available vendors and items'],
    ['MyFitnessPal [8], [10]','Personalized plans with meal logging and macro totals','Budget-friendly planning customizations','Uses time, diet, allergies and food preferences'],
    ['Eat This Much [9]','Automatic daily or weekly meal plans and intake tracking','Budget setting and grocery lists','Uses cook time, nutrition targets, diet and food tastes'],
    ['Cravo (proposed)','Up to three ranked choices for the current meal','Confirmed INR ledger and dated city prices set the meal cap','Enforces diet, allergens, equipment and time before ranking']],
    64,204,[211,305,294,342],[48,74,74,74,74],{size:18,header:16});
  band(s,'Design focus  ·  Apply the current ledger balance and available equipment to a single meal decision.');
  notes(s,'The table compares documented capabilities without inferring feature absence. Swiggy publishes food delivery and grocery functions. MyFitnessPal documents budget customizations under Premium+ and availability by market. Eat This Much documents diet, cost, time, and pantry features. In Cravo, the combined city-price, ledger and equipment enforcement is a proposed workflow. Live cross-vendor comparisons belong to future scope.',[7,8,9,10]);
}

// 09 — Proposed system
{
  const s=page('05 / Existing and proposed systems','Proposed meal options',
    'Cravo returns up to three distinct options when the catalog and active constraints allow them.');
  table(s,[['Category','Selection priority','Illustrative choice'],
    ['Super-budget','Lowest estimated cost among remaining feasible meals','Dal and rice with the required cookware'],
    ['Balanced','Weighted fit, with nutrition as the largest weight','Rice, dal and vegetables'],
    ['Quick','Shortest preparation time among remaining feasible meals','Curd rice if cooked rice is on hand']],
    64,211,[242,475,435],[46,73,73,73],{size:20});
  pairs(s,[['What the user sees','Serving size, ingredient quantities, equipment, preparation time, estimated cost and nutrients, instructions, projected balance and a short reason.']],64,510,1136,90);
  band(s,'Any substitution must pass the same feasibility checks before it appears.');
  notes(s,'Meal examples are illustrative and depend on budget, validated ingredients, dietary fit and available facilities. No live vendor integrations are assumed. Users with no cooking equipment can receive ready-to-eat, mess or canteen options when the catalog supports verification.');
}

// 10 — Architecture
{
  const s=page('06 / Design and methodology','System architecture',
    'FastAPI owns user authorization and ledger updates. The recommender uses curated data.');
  label(s,'Application and data',64,207,760);
  label(s,'Authentication and optional AI',878,207,338);
  const ui=node(s,'React web client  ·  Check-in, recommendations and history',64,239,748,48);
  const api=node(s,'FastAPI  ·  User ownership, profile, ledger and feedback',64,327,748,48);
  const eng=node(s,'Python recommendation engine  ·  Filter, rank, validate',64,415,748,48,{fill:C.dark,color:C.white,stroke:C.dark});
  const db=node(s,'PostgreSQL  ·  User records, catalog, nutrition and city prices',64,503,748,48);
  const auth=node(s,'Supabase Auth',878,239,338,48,{fill:C.white});
  const ai=node(s,'Optional Gemini API',878,415,338,48,{fill:C.pale,stroke:C.brown});
  const imports=node(s,'Curated catalog imports',878,503,338,48,{fill:C.white});
  connect(s,ui,api,'bottom','top');
  connect(s,api,eng,'bottom','top');
  connect(s,eng,db,'bottom','top');
  connect(s,ui,auth);
  connect(s,eng,ai,'right','left',{dashed:true});
  connect(s,imports,db,'left','right');
  txt(s,'HTTPS and access token',458,295,342,24,{size:15,color:C.muted});
  txt(s,'Validated context and ledger snapshot',458,383,348,24,{size:15,color:C.muted});
  txt(s,'Catalog and estimate queries',458,471,348,24,{size:15,color:C.muted});
  txt(s,'Sign-in and token issuance',882,296,331,24,{size:15,color:C.muted});
  txt(s,'Approved reason tags only',882,471,331,24,{size:15,color:C.muted});
  txt(s,'Recipes, nutrients and observed prices',882,560,331,25,{size:15,color:C.muted});
  caption(s,'Figure 1: Proposed System Architecture of Cravo');
  notes(s,'Arrows show request or data direction. Responses follow the reverse path. Supabase Auth issues a token that FastAPI verifies before resolving ownership. The API also uses PostgreSQL for profile and ledger reads and transactional writes. The catalog importer is an administrative process. In an LLM timeout or validation failure, the engine uses a deterministic template. Optional future integration points include maps and notification delivery.');
}

// 11 — Modules
{
  const s=page('06 / Design and methodology','Functional modules',
    'The check-in updates current context. The ledger and meal history record confirmed actions.');
  table(s,[['Module','Responsibilities and interactions'],
    ['Identity and onboarding','Sign-in, city, budget, dietary rules, cuisines, nutrition goal, equipment and usual preparation time.'],
    ['Daily check-in','Capture time, hunger, pantry, recent meals, available equipment and mess or purchase preference. Mood and stress are optional and self-reported.'],
    ['Catalog, pricing and nutrition','Maintain recipe ingredients, tools, dated regional prices and versioned nutrient records. Calculate cost and nutrients per serving.'],
    ['Recommendation engine','Retrieve candidates, check hard rules, rank feasible meals and validate explanations or use a template.'],
    ['Budget, history and support','Confirm expenses, update balance and summaries, log meals and feedback, and support budget alerts and optional reminders.']],
    64,204,[305,847],[47,66,72,72,66,72],{size:19});
  notes(s,'Onboarding can capture vegetarian, non-vegetarian, eggetarian, vegan or Jain preferences. Equipment can include a kettle, induction cooktop, rice cooker, microwave, stove, utensils or no tools. Ready-to-eat and purchased choices are catalog-backed where available. The internal ledger supports manual recording and planned summaries, with no assumption of payment processing.');
}

// 12 — Workflow
{
  const s=page('06 / Design and methodology','Meal recommendation workflow',
    'The decision branch checks all hard constraints. A confirmed expense updates the next request.');
  const a=node(s,'Register, set profile\nand food budget',64,222,235,64);
  const b=node(s,'Check in and\nnormalize context',356,222,235,64);
  const c=node(s,'Retrieve candidates\nand apply hard rules',648,222,235,64);
  const d=node(s,'Feasible\nmeal?',955,207,176,94,{geometry:'diamond',size:15});
  const fail=node(s,'Explain the constraint.\nOffer vetted alternatives.',879,350,337,64,{fill:C.pale,stroke:C.brown,size:17});
  const e=node(s,'Estimate nutrients, rank\nand assign categories',648,350,235-32,64,{size:17});
  const f=node(s,'Validate explanations\nand show choices',356,350,235,64);
  const g=node(s,'Select a meal and\npreview the balance',64,350,235,64);
  const h=node(s,'Confirm actual spending\nand log consumption',64,501,255,67,{size:18});
  const i=node(s,'Update ledger, nutrition\nhistory and feedback',387,501,276,67,{size:18});
  const j=node(s,'Use history to inform\nthe next recommendation',731,501,400,67,{fill:C.dark,color:C.white,stroke:C.dark});
  connect(s,a,b);connect(s,b,c);connect(s,c,d);
  connect(s,d,fail,'bottom','top');
  connect(s,d,e,'left','right',{kind:'elbow'});
  connect(s,e,f,'left','right');connect(s,f,g,'left','right');
  connect(s,g,h,'bottom','top');connect(s,h,i);connect(s,i,j);
  txt(s,'YES',855,307,52,22,{size:14,bold:true,color:C.teal});
  txt(s,'NO',1063,314,56,22,{size:14,bold:true,color:C.brown});
  caption(s,'Figure 2: Meal Recommendation Workflow');
  notes(s,'The hard-rule evaluation includes cost computed from the applicable price records. A failed candidate does not enter the scoring stage. Where a catalog option can be verified as safe and feasible it can be included as an alternative. The user separately confirms the expense and records consumption. When both happen together, write them atomically. Feedback recalibrates bounded preference signals.');
}

// 13 — Hybrid method
{
  const s=page('06 / Design and methodology','Hybrid recommendation method',
    'Deterministic checks establish eligibility. The optional language model explains eligible choices [1]–[3].');
  label(s,'Eligibility checks',64,207,538);
  label(s,'Ranking, explanation and feedback',654,207,562);
  pairs(s,[
    ['Normalize and retrieve','Resolve the budget cap, diet, exclusions, equipment and time. Retrieve structured meals with recipe and procurement records.'],
    ['Verify feasibility','Reject any diet, allergen, equipment, time or budget violation. Exclude unknown allergen status when an allergy is active.'],
    ['Handle missing records','Withhold budget verification when prices are missing or stale. Show the limiting reason if no candidate qualifies.']
  ],64,244,531,110);
  pairs(s,[
    ['Score feasible candidates','Compare estimated serving nutrients, cost, prep time, preference and context. Select up to three different meals.'],
    ['Validate the explanation','Check meal IDs and reason tags. Render approved cost, nutrient and instruction fields from structured records. Use a template on failure.'],
    ['Update preferences','Use meal logs and feedback to adjust bounded preference signals for future requests.']
  ],654,244,562,110);
  band(s,'Nutrition estimate [5], [6]  ·  Scale per-100 g values by edible ingredient weight and divide by recipe yield.');
  notes(s,'Candidate retrieval and filters precede any score. Nutrition goal, location, hunger, optional mood and recent meals may influence ranking. Allergy and dietary requirements are enforced. A substitution is evaluated as a changed recipe. For explanation safety, validate structured IDs and reason tags, restrict the output to explanatory text, and render factual fields separately. This is a rules-based heuristic with optional generation and feedback-based personalization.',[1,2,3,5,6]);
}

// 14 — Scoring
{
  const s=page('06 / Design and methodology','Recommendation algorithm and scoring',
    'The proposed heuristic scores only feasible meals. The weights are design parameters awaiting evaluation.',true);
  txt(s,'S(m) = w₁B(m) + w₂N(m) + w₃T(m) + w₄P(m) + w₅C(m)',64,213,1152,66,{size:36,bold:true,color:C.white});
  txt(s,'Each signal is in [0, 1]. The weights are non-negative and sum to 1.',66,281,1148,39,{size:21,color:C.sage});
  label(s,'Signals',64,343,550,true);
  label(s,'Selection order',657,343,559,true);
  rule(s,64,369,535,'#52736A');rule(s,657,369,559,'#52736A');
  const lines=[
    'B  Affordability = 1 − cost ÷ cap when cap > 0',
    'N  Fit to nutrition goal using serving estimates',
    'T  Convenience given estimated prep time',
    'P  Fit to stated preferences and bounded feedback',
    'C  Fit to check-in and variety relative to history'
  ];
  lines.forEach((v,i)=>txt(s,v,64,384+36*i,548,32,{size:19,color:C.sage}));
  const order=[
    '1. Super-budget  ·  Lowest estimated cost',
    '2. Balanced  ·  Highest S with nutrition weighted most',
    '3. Quick  ·  Shortest estimated preparation time'
  ];
  order.forEach((v,i)=>txt(s,v,657,384+36*i,559,32,{size:19,bold:true,color:C.white}));
  txt(s,'Skip used meals. Break ties by higher S where applicable, then lower cost, then meal ID.',657,498,556,74,{size:18,color:C.sage});
  band(s,'A zero cap permits only verified zero-incremental-cost choices. For those choices, use B = 1.',604,true);
  notes(s,'Illustrative balanced weights (B,N,T,P,C): (0.20, 0.40, 0.15, 0.15, 0.10). For signals (0.25, 0.80, 0.60, 0.70, 0.50), S = 0.615. Use the same versioned scoring policy for repeatable tests. With three or more eligible distinct meals, pick one per role in the displayed order. With fewer meals, show only the distinct categories that can be filled. Feedback affects bounded preference signals. The ranking policy is not a trained model. Sources [1]–[3] inform the method but do not validate these weights.',[1,2,3]);
}

// 15 — Budget
{
  const s=page('06 / Design and methodology','Budget allocation and meal cost',
    'Estimated spending updates the preview. Confirmed spending updates the INR ledger.');
  label(s,'Budget and price rules',64,205,670);
  const eq=[
    ['Remaining balance R','Monthly allocation − confirmed expenditure'],
    ['Flexible daily allowance','max(0, R) ÷ days left, while the period is open'],
    ['Estimated meal cost','Σ (unit price × normalized quantity) + applicable extras'],
    ['Projected balance','R − estimated meal cost']
  ];
  pairs(s,eq,64,238,684,76);
  shape(s,'rect',793,207,423,349,C.dark);
  label(s,'Illustrative example',816,226,372,true);
  txt(s,'₹110 over 3 days',816,265,374,45,{size:29,bold:true,color:C.white});
  txt(s,'≈ ₹36.67/day',816,316,374,63,{size:45,bold:true,color:C.gold});
  rule(s,816,394,371,'#52736A');
  txt(s,'A ₹30 meal fits that allowance if it passes the other checks.',816,409,365,55,{size:19,color:C.sage});
  txt(s,'Confirm ₹30 → ₹80 remains.\nOn the next day: ₹80 ÷ 2 = ₹40/day.',816,474,375,63,{size:19,bold:true,color:C.white});
  txt(s,'Meal cap = lower of spendable balance and today’s unused limit. A closed period has no allowance.',64,569,1152,29,{size:18,color:C.ink});
  band(s,'An extremely low budget can leave no nutritionally suitable meal [4].');
  notes(s,'Store money in integer paise. For enforcing the cap, compute the day’s starting guidance from the recorded balance before that local calendar day divided by days left inclusive. Lower it using the user’s daily limit if configured, then subtract confirmed spending today and clamp at zero. The request cap is the minimum of that unused daily limit and the spendable current balance. A user may still record a genuine expense above the suggested allowance, which can produce a visible negative balance. Use the canonical unit and observed date for each city price. Convert quantity into the price basis before multiplication. Floor enforceable availability to paise, round illustrative display to two decimals, and handle closed periods without division.',[4]);
}

// 16 — Database design
{
  const s=page('06 / Design and methodology','Relational database design',
    'Join tables map meals to ingredients and equipment. Confirmed expenses belong to a user’s budget period.');
  label(s,'User and ledger records',64,205,552);
  label(s,'Meal catalog and price records',661,205,555);
  shape(s,'rect',633,233,1,286,C.line);
  const n=(t,x,y,w=154,h=34,fill=C.white)=>node(s,t,x,y,w,h,{fill,size:15});
  const u=n('Users',64,353,100,42,C.sage);
  const profile=n('User_Profiles',232,237), b=n('Budgets',232,285), log=n('Meal_Logs',232,333),
    f=n('User_Feedback',232,381), ue=n('User_Equipment',232,429), r=n('Dietary_Restrictions',232,477,171);
  const ex=n('Expense_Transactions',443,285,179);
  const m=n('Meals',661,322,89,44,C.sage);
  const mi=n('Meal_Ingredients',797,260,151), me=n('Meal_Equipment',797,425,151);
  const ing=n('Ingredients',1006,260,200,34,C.sage), eq=n('Equipment',1006,425,200,34,C.sage);
  const prices=n('Regional_Prices',1006,316,200), nutrients=n('Ingredient_Nutrients',1006,372,200);
  function edge(a,b,side='right',to='left',kind='straight'){connect(s,a,b,side,to,{kind,arrow:false});}
  for(const item of [profile,b,log,f,ue,r])edge(u,item);
  edge(b,ex);edge(m,mi);edge(m,me);edge(mi,ing);edge(me,eq);
  edge(ing,prices,'right','right','elbow');
  edge(ing,nutrients,'right','right','elbow');
  [[185,243,'1:1'],[190,285,'1:N'],[190,317,'1:N'],[190,377,'1:N'],[190,432,'1:N'],[190,487,'1:N'],
    [400,288,'1:N'],[756,277,'1:N'],[756,421,'1:N'],[957,259,'N:1'],[957,424,'N:1']].forEach(([x,y,v])=>
    txt(s,v,x,y,43,15,{size:11,bold:true,color:C.brown}));
  txt(s,'Ingredients → Regional_Prices and Ingredient_Nutrients  (1:N)',662,482,553,35,{size:15,color:C.muted});
  txt(s,'Cross-links  ·  Meal logs and feedback → Meals. User equipment → Equipment. Dietary restrictions may reference Ingredients.',64,532,1152,49,{size:17,color:C.ink});
  txt(s,'Integrity  ·  Foreign keys, composite join keys, unique user-period budgets and idempotent expense writes.',64,579,1152,33,{size:17,color:C.ink});
  caption(s,'Figure 3: Proposed Entity Relationship Diagram of Cravo');
  notes(s,'Users(user_id PK) has one User_Profiles record via unique user_id FK. Profiles hold city, diet, goal, and preparation limit. Dietary_Restrictions holds user_id FK and an optional ingredient_id FK. User_Equipment(user_id, equipment_id), Meal_Equipment(meal_id, equipment_id), and Meal_Ingredients(meal_id, ingredient_id) use composite PKs. Meal_Ingredients stores quantity and unit. Meal_Logs and User_Feedback each have user_id and meal_id FKs. Budgets has a unique user and period combination. Expense_Transactions has budget_id FK, optional meal_log_id FK, confirmed amount in paise, date and idempotency key. Regional_Prices stores ingredient, city, unit, observation date, and source. Ingredient_Nutrients can key ingredient, nutrient and source version. The links to Meals, Equipment and Ingredients shown in the cross-link note run many-to-one through their foreign keys.');
}

// 17 — UML use cases
{
  const s=page('06 / Design and methodology','Use cases',
    'The catalog maintainer supplies source records. The AI service supports the optional explanation use case.');
  shape(s,'rect',257,213,744,374,'none',C.line);
  label(s,'Cravo application',277,225,700);
  const a=node(s,'«actor»\nEnd user',64,357,150,68,{fill:C.dark,stroke:C.dark,color:C.white,size:17});
  const maint=node(s,'«actor»\nCatalog maintainer',1036,324,180,68,{size:16});
  const ai=node(s,'«system»\nAI service',1036,481,180,66,{fill:C.pale,stroke:C.brown,size:17});
  const userCases=[
    'Sign in and manage profile / diet','Set the food budget and check in',
    'Get meal options and instructions','Log consumption and actual spending',
    'Review analytics and give feedback'
  ];
  for(let k=0;k<userCases.length;k++){
    const el=node(s,userCases[k],277,257+62*k,385,49,{geometry:'ellipse',fill:C.white,size:15});
    connect(s,a,el,'right','left',{arrow:false});
  }
  const cur=node(s,'Curate recipes, prices\nand nutrition data',700,324,280,65,{geometry:'ellipse',fill:C.white,size:15});
  const exp=node(s,'Explain approved\nmeal choices',700,480,280,65,{geometry:'ellipse',fill:C.white,size:15});
  connect(s,maint,cur,'left','right',{arrow:false});
  connect(s,ai,exp,'left','right',{arrow:false,dashed:true});
  caption(s,'Figure 4: Proposed Use Case Diagram');
  notes(s,'The catalog maintainer is a proposed role and may use curated imports during the mini project. Catalog responsibilities include nutrition, price, dietary and equipment metadata. The explanation use case can be fulfilled by the model or by a deterministic template. The actors shown use the application boundary.');
}

// 18 — Technology choices
{
  const s=page('07 / Technologies and tools','Proposed technology stack',
    'One mobile-first web client, one application API and one relational data store.');
  table(s,[['Component','Use in Cravo','Reason for selection'],
    ['React, TypeScript, Tailwind CSS','Responsive check-in, recommendations, history and settings','Typed form data and shared interface styles'],
    ['Python, FastAPI, REST','Authorization, validation, ledger operations and recommendations','Typed request models and testable ranking logic'],
    ['Supabase PostgreSQL and Auth','Relational records and user identity','Transactions, foreign keys and token-based sign-in'],
    ['Gemini API (optional)','Explain approved meal choices','Text generation with a deterministic fallback'],
    ['GitHub and Figma','Source collaboration and interface prototyping','Versioned changes and reviewable designs'],
    ['Vercel and Render','Proposed web and API hosting','Independent hosting for the frontend and Python API']],
    64,207,[310,402,440],[45,60,60,60,60,60,60],{size:18});
  notes(s,'The stack is a coherent proposed design. A permission-based maps integration may support future local discovery. Structured nutrition and regional price inputs are curated first. Recommendation feasibility and cost calculations remain available when the optional language model is unavailable.');
}

// 19 — Progress
{
  const s=page('06 / Design and methodology','Phase 2 progress and milestones',
    'The supplied materials document requirements and system design. Implementation status is unconfirmed.');
  table(s,[['Status','Scope','Evidence or milestone'],
    ['Phase 1 established','Problem, audience, workflow and three meal categories','Concept and requirements documented'],
    ['Phase 2 specified','Architecture, schema, ranking rules, ledger formulas and evaluation protocol','Design documented in the synopsis and presentation'],
    ['Implementation to confirm','API, database, web flow, data seeding and optional LLM','Demonstrate sign-in, check-in, recommendation and one confirmed expense'],
    ['Evaluation planned','Functional, constraint, latency and usability checks','Execute the protocol and capture observations after the core workflow is available'],
    ['Future scope','Live pricing, hyperlocal discovery and broader personalization','Depends on data coverage, access and user feedback']],
    64,205,[258,418,476],[46,64,68,72,70,65],{size:19});
  band(s,'Next milestone  ·  Demonstrate the full workflow with a seeded catalog and a confirmed ledger entry.');
  notes(s,'The supplied material does not verify a connected backend, deployed app, trained recommender or recorded experiments. The milestone is a proposed sequence: seed catalog, sign in, check in, show feasible options, select one, confirm the expense, and verify the resulting balance and history.');
}

// 20 — Evaluation
{
  const s=page('06 / Design and methodology','Testing and evaluation strategy',
    'Illustrative cases define expected behavior. Metric values will be collected after implementation.');
  table(s,[['Test input','Expected behavior'],
    ['₹25 cap and ₹30 meal','Reject candidate. Explain if none pass.'],
    ['Peanut allergy, no cooker','Exclude unknown allergen status and unavailable tools.'],
    ['Missing or stale city price','Withhold budget verification and surface uncertainty.'],
    ['Optional AI times out','Return the same choices with template explanations.'],
    ['Duplicate or unauthorized expense','Record a retry once. Reject cross-account edits.']],
    64,213,[236,403],[45,53,58,58,58,61],{size:17,header:15});
  label(s,'Proposed measures',753,215,463);
  const met=[
    ['Constraint compliance','Passing recommendations ÷ applicable recommendations, by rule.'],
    ['Cost error and latency','Mean absolute cost error in INR for the same serving. Report median and p95 request latency.'],
    ['Acceptance and usability','Selected ÷ shown. Also capture no-option rate, task completion and structured feedback.']
  ];
  pairs(s,met,753,252,463,101);
  band(s,'Functional tests cover sign-in, onboarding, selection, spending, history and analytics.');
  notes(s,'Use a fixed catalog and dated price snapshots for repeatable recommendation tests. Include no-feasible-set, zero remaining days, overspending, unit conversion, invalid expense amount and concurrent retries. Test auth enforcement, owner isolation and input validation. Use the same serving and regional price basis when comparing observed costs with estimates. Record latency with and without the optional explanation. Run scripted mobile and keyboard tasks for check-in, meal selection and confirming an expense. Proposed measures are defined here without results.');
}

// 21 — Security
{
  const s=page('06 / Design and methodology','Security, privacy and limitations',
    'The design validates ownership and inputs on the server and exposes uncertainty in meal estimates.');
  table(s,[['Risk or limitation','Proposed mitigation'],
    ['Sensitive profile and location data','Collect the minimum needed. Make location opt-in and define retention and deletion.'],
    ['Cross-account access and invalid writes','Verify the session and ownership, validate inputs, keep secrets server-side and enforce database constraints.'],
    ['Stale prices and sparse meal data','Keep date, city and source. Label estimates and withhold budget verification when key inputs are missing.'],
    ['Uncertain allergens or nutrient estimates','Exclude unverifiable options for declared allergies. Present nutrients as estimated general guidance [5], [6].'],
    ['Unavailable AI, limited history or tight budgets','Use template explanations and stated preferences. Report when the catalog has no feasible option.']],
    64,205,[424,728],[47,65,65,65,65,65],{size:19});
  notes(s,'Explicitly test authorization on reads and writes and database consistency under retries and concurrency. Keep dietary and health-related preferences private. Share only the approved reason facts necessary for optional explanation. Restaurant and mess allergen information may be incomplete. Cravo cannot infer clinical deficiencies or guarantee dietary adequacy or health outcomes. Fresh prices and accurate portion sizes affect all estimates.',[5,6]);
}

// 22 — Outcome and future scope
{
  const s=page('08 / Expected outcome','Expected outcomes and future scope',
    'The core deliverable is a workflow for choosing, explaining and recording a feasible meal.',true);
  label(s,'Intended outcomes',64,210,539,true);
  label(s,'Future extensions',660,210,556,true);
  pairs(s,[
    ['More practical meal choices','Show affordable meals that match diet and cooking resources.'],
    ['Clearer spending decisions','Show the daily allowance, estimated meal cost and recorded food spending.'],
    ['More consistent meals','Reduce avoidable meal skipping through timely choices and optional reminders.']
  ],64,247,530,106,true);
  pairs(s,[
    ['Authorized price comparisons','Compare home cooking, delivery, quick commerce, kirana and mess choices.'],
    ['Permission-based local discovery','Find stores, markets and canteens where data coverage permits.'],
    ['Expanded access and planning','Explore pantry tracking, receipt logging, weekly plans, Indian languages and offline access.']
  ],660,247,556,106,true);
  band(s,'Evaluate usefulness through task completion, recommendation acceptance and structured user feedback.',604,true);
  notes(s,'The expected benefits are hypotheses. Other future ideas include voice input, meal scheduling, mobile clients and preference learning once sufficient data exists. Price comparison and location discovery depend on data access, authorization and freshness.');
}

// 23 — References
{
  const s=page('09 / References','References',
    'Numbered sources used in the literature survey, methodology and existing-system comparison.');
  const entries=[
    ['J. Freyne and S. Berkovsky, “Intelligent food planning: personalized recipe recommendation,” in Proc. 15th Int. Conf. Intelligent User Interfaces, 2010, pp. 321–324.','doi: 10.1145/1719970.1720021'],
    ['G. Adomavicius and A. Tuzhilin, “Context-aware recommender systems,” in Recommender Systems Handbook, 2nd ed. Springer, 2015, pp. 191–226.','doi: 10.1007/978-1-4899-7637-6_6'],
    ['A. Felfernig, G. Friedrich, D. Jannach, and M. Zanker, “Constraint-based recommender systems,” in Recommender Systems Handbook, 2nd ed. Springer, 2015, pp. 161–190.','doi: 10.1007/978-1-4899-7637-6_5'],
    ['A. Deptford et al., “Cost of the Diet: a method and software to calculate the lowest cost of meeting recommended intakes of energy and nutrients from local foods,” BMC Nutr., vol. 3, art. 26, 2017.','doi: 10.1186/s40795-017-0136-4'],
    ['T. Longvah, R. Ananthan, K. Bhaskarachary, and K. Venkaiah, Indian Food Composition Tables 2017. Hyderabad, India: ICMR–NIN, 2017.','ICMR–NIN publication'],
    ['ICMR–NIN Expert Committee, Dietary Guidelines for Indians, rev. ed. Hyderabad, India: ICMR–NIN, 2024.','ICMR–NIN publication'],
    ['Swiggy, “Our Business.” [Online]. Accessed Nov. 24, 2026.','Swiggy corporate documentation'],
    ['MyFitnessPal, “How to use the Meal Planner.” [Online]. Accessed Nov. 24, 2026.','MyFitnessPal Help'],
    ['Eat This Much, “What do I get for creating an account?” [Online]. Accessed Nov. 24, 2026.','Eat This Much Help'],
    ['MyFitnessPal, “Premium+.” [Online]. Accessed Nov. 24, 2026.','MyFitnessPal Help']
  ];
  entries.forEach(([value,link],i)=>{
    const x=i<4?64:665;
    const y=i<4?194+i*108:194+[0,90,170,234,298,362][i-4];
    const lh=i<4?76:i<6?57:39;
    txt(s,'['+(i+1)+']',x,y,44,28,{size:16,bold:true,color:C.teal});
    txt(s,value,x+48,y,503,lh,{size:15.5});
    txt(s,link,x+48,y+lh,503,20,{size:14,color:C.teal,link:refs[i]});
  });
  notes(s,'Persistent source links are included below and are clickable on the slide. Freyne and Berkovsky author-hosted full paper: https://shlomo-berkovsky.github.io/files/pdf/IUI10b.pdf.',[1,2,3,4,5,6,7,8,9,10]);
}

// 24 — Closing
{
  const s=p.slides.add();s.background.fill=C.dark;
  txt(s,'PHASE 2 MINI PROJECT EVALUATION',64,69,1152,27,{size:15,bold:true,color:C.gold});
  rule(s,64,112,1152,'#52736A');
  txt(s,'Cravo',59,215,1157,111,{size:94,bold:true,color:C.white});
  txt(s,'Your Smart Meal Companion',65,337,1150,54,{size:33,color:C.sage});
  txt(s,'Thank you',65,463,1150,51,{size:31,bold:true,color:C.white});
  foot(s,24,true);
  notes(s,'Questions and discussion.');
}

if(p.slides.items.length!==24) throw new Error('Expected 24 slides');
const pptx = await PresentationFile.exportPptx(p);
await pptx.save(path.join(here,'candidate.pptx'));
