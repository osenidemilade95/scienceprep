/* SciencePrep curriculum data (MVP: science-related courses only).
   Questions are ORIGINAL items written to O-Level syllabus topics
   (WAEC/NECO/JAMB patterns). Each carries: source, yearTag (priority band), difficulty. */
window.SCIENCE_PREP = {
  subjects: {
    english: {
      id: 'english', name: 'English Language', code: 'ENG',
      summary: 'Comprehension, lexis and structure, oral forms, and essay writing.',
      topics: [
        { id: 'eng-comprehension', name: 'Comprehension strategies', minutes: 25,
          lesson: 'Read the passage twice: first for the big idea, then for details the questions ask about. Underline signal words (however, therefore, finally) and names/numbers. Answer in your own words unless the question says quote. For inference questions, look for what the passage implies, not what it states directly.',
          videoQuery: 'WAEC English comprehension strategies',
          exercises: [
            { prompt: 'List three steps you take before answering comprehension questions.', answer: 'Read for the main idea, underline signal words and details, then answer in your own words (quoting only when asked).' },
            { prompt: 'A question asks "According to the passage…". What should your answer be based on?', answer: 'Evidence inside the passage only — not outside knowledge or opinion.' },
          ],
          questions: [
            { q: 'Which technique helps most in answering inference questions in a passage?', options: ['Memorising the passage word for word', 'Reading between the lines for implied meaning', 'Skipping difficult paragraphs', 'Answering from personal experience'], answer: 1, explanation: 'Inference questions ask what the passage implies, so you read between the lines using clues in the text.', yearTag: '2024–2022', difficulty: 'Easy', source: 'original' },
            { q: 'In comprehension, signal words such as "however" and "therefore" mainly help you to', options: ['Count the words in the passage', 'Follow how ideas connect and contrast', 'Note the writer’s name', 'Memorise spelling'], answer: 1, explanation: 'Connectives show relationship between ideas — contrast, cause, sequence — which guides accurate answers.', yearTag: '2024–2022', difficulty: 'Easy', source: 'original' },
          ] },
        { id: 'eng-lexis', name: 'Lexis and structure', minutes: 30,
          lesson: 'Synonyms and antonyms: replace a word with one of the same (or opposite) meaning without breaking the sentence. Concord: subjects and verbs must agree (the plural verb follows a plural subject). Idioms: meaning is figurative — "break the ice" means to start a conversation, not to smash ice. Sentence types: simple, compound, complex.',
          videoQuery: 'WAEC English lexis and structure concord synonyms',
          exercises: [
            { prompt: 'Give a synonym for "rapid" and an antonym for "scarce".', answer: 'Fast/quick; abundant/plentiful.' },
            { prompt: 'Correct this sentence: "The list of items are on the table."', answer: 'The list of items is on the table (the subject "list" is singular).' },
          ],
          questions: [
            { q: 'Choose the sentence with correct concord.', options: ['The team have won the match yesterday', 'The team has won the match', 'The team are winning the match yesterday', 'The team were won the match'], answer: 1, explanation: '"Team" is treated as a singular unit here, so it takes "has". "Yesterday" rules out present continuous.', yearTag: '2024–2022', difficulty: 'Medium', source: 'original' },
            { q: 'The antonym of "transparent" is', options: ['Clear', 'Fragile', 'Opaque', 'Delicate'], answer: 2, explanation: 'Transparent lets light pass through clearly; opaque blocks it — they are opposites.', yearTag: '2023–2021', difficulty: 'Easy', source: 'original' },
          ] },
        { id: 'eng-oral', name: 'Oral forms and stress', minutes: 20,
          lesson: 'Vowel sounds: distinguish /ɪ/ (ship) from /iː/ (sheep). Consonant clusters at word ends can be tricky — practise words like "asked" and "texts". Stress patterns change meaning: IMport (noun) vs imPORT (verb). Listen for the stressed syllable in each word.',
          videoQuery: 'WAEC English oral forms vowel sounds stress',
          exercises: [
            { prompt: 'Write one word with the /ɪ/ sound and one with /iː/.', answer: 'Ship (/ɪ/); sheep (/iː/).' },
            { prompt: 'Mark the stress: REcord (noun) vs reCORD (verb) — write both.', answer: 'REcord = a document; reCORD = to register.' },
          ],
          questions: [
            { q: 'Which pair has the same vowel sound in the underlined part? ship — sheep', options: ['Yes, both /iː/', 'Yes, both /ɪ/', 'No — ship is /ɪ/, sheep is /iː/', 'No — ship is /iː/, sheep is /ɪ/'], answer: 2, explanation: 'Ship has the short /ɪ/ sound; sheep has the long /iː/ sound.', yearTag: '2024–2022', difficulty: 'Medium', source: 'original' },
          ] },
      ],
    },
    mathematics: {
      id: 'mathematics', name: 'Mathematics', code: 'MTH',
      summary: 'Algebra, geometry, trigonometry, sets, statistics and financial mathematics.',
      topics: [
        { id: 'mth-indices', name: 'Indices and logarithms', minutes: 35,
          lesson: 'Index laws: a^m × a^n = a^(m+n); a^m ÷ a^n = a^(m−n); (a^m)^n = a^(mn); a^0 = 1; a^(1/2) = √a. Logarithms are the inverse: if a^x = y then log_a y = x. Common log (base 10) is used in tables: log 1000 = 3 because 10^3 = 1000. Remember log(ab) = log a + log b and log(a/b) = log a − log b.',
          videoQuery: 'indices and logarithms WAEC mathematics lesson',
          exercises: [
            { prompt: 'Simplify 2^3 × 2^4 ÷ 2^2.', answer: '2^(3+4−2) = 2^5 = 32.' },
            { prompt: 'If log₁₀ x = 4, find x.', answer: 'x = 10^4 = 10,000.' },
          ],
          questions: [
            { q: 'Simplify (3^2 × 3^3) ÷ 3^4.', options: ['3', '9', '27', '81'], answer: 0, explanation: 'Add exponents in the numerator: 3^(2+3) = 3^5; divide by 3^4 gives 3^(5−4) = 3^1 = 3.', yearTag: '2024–2022', difficulty: 'Easy', source: 'original' },
            { q: 'If log₁₀ 2 = 0.3010, the value of log₁₀ 20 is', options: ['0.3010', '1.3010', '2.3010', '20.3010'], answer: 1, explanation: '20 = 2 × 10, so log 20 = log 2 + log 10 = 0.3010 + 1 = 1.3010.', yearTag: '2024–2022', difficulty: 'Medium', source: 'original' },
          ] },
        { id: 'mth-algebra', name: 'Algebraic expressions and equations', minutes: 35,
          lesson: 'Expand brackets by multiplying every term inside by the outside factor. Factorise by finding the highest common factor first. Solve linear equations by keeping x terms on one side and numbers on the other, doing the same operation to both sides. Quadratic equations: factorise, or use x = (−b ± √(b²−4ac)) / 2a.',
          videoQuery: 'algebraic expressions equations WAEC mathematics',
          exercises: [
            { prompt: 'Expand 3(x + 4) − 2x.', answer: '3x + 12 − 2x = x + 12.' },
            { prompt: 'Solve 2x + 5 = 15.', answer: '2x = 10 → x = 5.' },
          ],
          questions: [
            { q: 'Solve for x: 3x − 7 = 11.', options: ['x = 4', 'x = 6', 'x = 18', 'x = −6'], answer: 1, explanation: 'Add 7 to both sides: 3x = 18, so x = 6.', yearTag: '2024–2022', difficulty: 'Easy', source: 'original' },
            { q: 'Factorise completely: 6x² + 9x.', options: ['3x(2x + 3)', '3x(x + 9)', '6x(x + 3)', 'x(6x + 9)'], answer: 0, explanation: 'Highest common factor is 3x: 6x² ÷ 3x = 2x and 9x ÷ 3x = 3.', yearTag: '2023–2021', difficulty: 'Medium', source: 'original' },
          ] },
        { id: 'mth-sets', name: 'Sets and probability', minutes: 25,
          lesson: 'A set lists distinct elements. n(A) is the number of elements. For two sets: n(A∪B) = n(A) + n(B) − n(A∩B) (elements in both are counted twice). The complement A′ means elements not in A, within the universal set. Probability of an event = favourable outcomes ÷ total possible outcomes; it is always between 0 and 1.',
          videoQuery: 'sets and probability WAEC mathematics lesson',
          exercises: [
            { prompt: 'U = {1…10}, A = {2,4,6,8,10}. Find n(A′) where A′ is the complement in U.', answer: 'U has 10 elements, A has 5, so n(A′) = 5.' },
            { prompt: 'A fair die is thrown once. Probability of an even number?', answer: '3 favourable (2,4,6) out of 6 = 1/2.' },
          ],
          questions: [
            { q: 'If n(A)=8, n(B)=6 and n(A∩B)=3, then n(A∪B) is', options: ['11', '14', '17', '9'], answer: 0, explanation: 'n(A∪B) = 8 + 6 − 3 = 11 (the intersection was counted twice).', yearTag: '2024–2022', difficulty: 'Easy', source: 'original' },
            { q: 'From a bag of 4 red and 6 blue balls, one ball is drawn at random. P(red) =', options: ['2/5', '3/5', '4/10', '6/10'], answer: 0, explanation: 'Favourable red balls = 4; total balls = 10; 4/10 simplifies to 2/5.', yearTag: '2023–2021', difficulty: 'Medium', source: 'original' },
          ] },
        { id: 'mth-trig', name: 'Trigonometry', minutes: 30,
          lesson: 'In a right-angle triangle: sin θ = opposite/hypotenuse, cos θ = adjacent/hypotenuse, tan θ = opposite/adjacent (SOHCAHTOA). Pythagorean theorem: a² + b² = c² where c is the hypotenuse. Angles of elevation are measured up from the horizontal. Sine rule in any triangle: a/sin A = b/sin B = c/sin C.',
          videoQuery: 'trigonometry SOHCAHTOA WAEC mathematics',
          exercises: [
            { prompt: 'A right triangle has legs 6 and 8. Find the hypotenuse.', answer: '√(36+64) = √100 = 10.' },
            { prompt: 'If sin θ = 3/5, write cos θ (θ acute).', answer: 'cos θ = 4/5 (3-4-5 triangle).' },
          ],
          questions: [
            { q: 'A ladder 10 m long leans on a wall reaching 8 m high. How far is its foot from the wall?', options: ['4 m', '6 m', '12 m', '18 m'], answer: 1, explanation: 'By Pythagoras: distance² = 10² − 8² = 36, so distance = 6 m.', yearTag: '2024–2022', difficulty: 'Medium', source: 'original' },
            { q: 'If tan θ = 3/4 (θ acute), sin θ is', options: ['3/5', '4/5', '3/4', '5/4'], answer: 0, explanation: 'Opposite 3, adjacent 4 → hypotenuse 5; sin = opposite/hypotenuse = 3/5.', yearTag: '2023–2021', difficulty: 'Medium', source: 'original' },
          ] },
      ],
    },
    physics: {
      id: 'physics', name: 'Physics', code: 'PHY',
      summary: 'Mechanics, waves, electricity, optics and modern physics foundations.',
      topics: [
        { id: 'phy-motion', name: 'Motion and forces', minutes: 30,
          lesson: 'Speed = distance ÷ time. Acceleration = change in velocity ÷ time. Newton’s second law: F = ma. Weight = mg (g ≈ 10 m/s² on Earth for rough work). Friction opposes motion and converts kinetic energy to heat. Momentum = mass × velocity; in a closed system it is conserved.',
          videoQuery: 'WAEC physics motion Newton laws force momentum',
          exercises: [
            { prompt: 'A car travels 120 km in 2 hours. Its average speed?', answer: '60 km/h.' },
            { prompt: 'A 5 kg mass accelerates at 3 m/s². Net force?', answer: 'F = ma = 15 N.' },
          ],
          questions: [
            { q: 'A body of mass 4 kg moves with velocity 5 m/s. Its momentum is', options: ['9 kg·m/s', '20 kg·m/s', '1.25 kg·m/s', '45 kg·m/s'], answer: 1, explanation: 'Momentum = mass × velocity = 4 × 5 = 20 kg·m/s.', yearTag: '2024–2022', difficulty: 'Easy', source: 'original' },
            { q: 'Which force opposes motion between surfaces in contact?', options: ['Gravity only', 'Friction', 'Normal reaction only', 'Tension'], answer: 1, explanation: 'Friction acts opposite to relative motion (or attempted motion) between surfaces.', yearTag: '2023–2021', difficulty: 'Easy', source: 'original' },
          ] },
        { id: 'phy-waves', name: 'Waves and sound', minutes: 25,
          lesson: 'Wave speed v = fλ (frequency × wavelength). Period T = 1/f. Sound travels fastest in solids, slower in liquids, slowest in gases — and cannot travel through a vacuum. Echoes happen when sound reflects off a hard surface. Pitch depends on frequency; loudness depends on amplitude.',
          videoQuery: 'waves sound frequency wavelength WAEC physics',
          exercises: [
            { prompt: 'A wave has frequency 50 Hz and wavelength 2 m. Its speed?', answer: 'v = fλ = 100 m/s.' },
            { prompt: 'Why can sound not travel through a vacuum?', answer: 'It needs material particles (a medium) to vibrate through.' },
          ],
          questions: [
            { q: 'A wave of frequency 440 Hz has wavelength 0.75 m. Its speed is approximately', options: ['330 m/s', '587 m/s', '220 m/s', '440 m/s'], answer: 0, explanation: 'v = fλ = 440 × 0.75 = 330 m/s — about the speed of sound in air.', yearTag: '2024–2022', difficulty: 'Medium', source: 'original' },
            { q: 'Sound travels fastest through', options: ['Air', 'Water', 'Steel', 'Vacuum'], answer: 2, explanation: 'Particles in solids are closely packed, so vibrations pass quickly; vacuum has no medium at all.', yearTag: '2023–2021', difficulty: 'Easy', source: 'original' },
          ] },
        { id: 'phy-electricity', name: 'Electricity and circuits', minutes: 35,
          lesson: 'Ohm’s law: V = IR. Power P = VI = I²R. Resistors in series add up (R = R₁ + R₂ + …); in parallel they combine as 1/R = 1/R₁ + 1/R₂ + … Electric charge Q = It (current × time). Fuses protect circuits by melting when current is too high.',
          videoQuery: 'Ohm law series parallel resistors WAEC physics',
          exercises: [
            { prompt: 'A 12 V battery drives 3 A. Resistance?', answer: 'R = V/I = 4 Ω.' },
            { prompt: 'Two 6 Ω resistors in parallel — equivalent resistance?', answer: '1/R = 1/6 + 1/6 = 1/3 → R = 3 Ω.' },
          ],
          questions: [
            { q: 'A current of 2 A flows through a 5 Ω resistor. The p.d. across it is', options: ['2.5 V', '7 V', '10 V', '0.4 V'], answer: 2, explanation: 'V = IR = 2 × 5 = 10 V.', yearTag: '2024–2022', difficulty: 'Easy', source: 'original' },
            { q: 'Which arrangement gives the greatest total resistance with two equal resistors?', options: ['Parallel', 'Series', 'Both equal', 'Neither'], answer: 1, explanation: 'Series resistances add (R + R = 2R); parallel gives R/2 — series is greater.', yearTag: '2023–2021', difficulty: 'Medium', source: 'original' },
          ] },
      ],
    },
    chemistry: {
      id: 'chemistry', name: 'Chemistry', code: 'CHM',
      summary: 'Atomic structure, periodic trends, acids/bases/salts, and organic basics.',
      topics: [
        { id: 'chm-structure', name: 'Atomic structure and bonding', minutes: 30,
          lesson: 'Atoms have protons and neutrons in the nucleus, electrons around it. Atomic number = proton count. Isotopes are atoms of the same element with different neutron numbers. Ionic bonding transfers electrons (e.g. NaCl); covalent bonding shares them (e.g. H₂O, CH₄). Molecule vs compound: a compound has two or more different elements chemically combined.',
          videoQuery: 'atomic structure bonding WAEC chemistry lesson',
          exercises: [
            { prompt: 'An atom has 11 protons and 12 neutrons. Its atomic number and mass number?', answer: 'Atomic number 11 (sodium); mass number 23.' },
            { prompt: 'Is CH₄ ionic or covalent? Why?', answer: 'Covalent — carbon and hydrogen share electron pairs.' },
          ],
          questions: [
            { q: 'Isotopes of an element have the same', options: ['Mass number', 'Neutron number', 'Proton number', 'Electron configuration in excited state'], answer: 2, explanation: 'Isotopes differ in neutrons but keep the same proton number — that is what defines the element.', yearTag: '2024–2022', difficulty: 'Easy', source: 'original' },
            { q: 'Sodium chloride is formed by', options: ['Sharing electrons', 'Transfer of electrons from sodium to chlorine', 'Pooling of electrons in a sea', 'Nuclear fusion'], answer: 1, explanation: 'Na loses its outer electron to Cl, forming Na⁺ and Cl⁻ ions held by electrostatic attraction.', yearTag: '2023–2021', difficulty: 'Medium', source: 'original' },
          ] },
        { id: 'chm-acids', name: 'Acids, bases and salts', minutes: 30,
          lesson: 'Acids turn blue litmus red and taste sour; bases turn red litmus blue and feel soapy. The pH scale runs 0–14: below 7 acidic, 7 neutral, above 7 alkaline. Neutralisation: acid + base → salt + water. Common salts: NaCl (table salt) from HCl + NaOH; CuSO₄ from H₂SO₄ + CuO.',
          videoQuery: 'acids bases salts pH WAEC chemistry',
          exercises: [
            { prompt: 'Write the neutralisation equation for HCl + NaOH.', answer: 'HCl + NaOH → NaCl + H₂O.' },
            { prompt: 'A solution has pH 3. Is it acidic, neutral or alkaline?', answer: 'Acidic (below 7).' },
          ],
          questions: [
            { q: 'Which pair correctly shows a neutralisation reaction?', options: ['HCl + NaOH → NaCl + H₂O', 'HCl + Zn → ZnCl₂ + H₂', 'CaCO₃ → CaO + CO₂ on heating', 'Fe + CuSO₄ → FeSO₄ + Cu'], answer: 0, explanation: 'Neutralisation is acid + base → salt + water. The other equations are displacement or decomposition reactions.', yearTag: '2024–2022', difficulty: 'Medium', source: 'original' },
            { q: 'Blue litmus turns red in the presence of', options: ['A base', 'An acid', 'A neutral salt solution', 'Distilled water'], answer: 1, explanation: 'Acids turn blue litmus red; bases turn red litmus blue.', yearTag: '2023–2021', difficulty: 'Easy', source: 'original' },
          ] },
        { id: 'chm-organic', name: 'Introduction to organic chemistry', minutes: 25,
          lesson: 'Organic compounds centre on carbon. Alkanes (CₙH₂ₙ₊₂) are saturated — single bonds only, general formula methane CH₄, ethane C₂H₆. Alkenes (CₙH₂ₙ) have a C=C double bond and are unsaturated (they decolourise bromine water). Alcohols contain the –OH group; ethanol is C₂H₅OH. Combustion of hydrocarbons gives CO₂ + H₂O.',
          videoQuery: 'alkanes alkenes organic chemistry WAEC',
          exercises: [
            { prompt: 'Write the molecular formula of the alkane with 5 carbons.', answer: 'C₅H₁₂ (CₙH₂ₙ₊₂).' },
            { prompt: 'How do you distinguish an alkene from an alkane in the lab?', answer: 'Add bromine water: alkenes decolourise it (addition reaction); alkanes do not.' },
          ],
          questions: [
            { q: 'The general formula of the alkanes is', options: ['CₙH₂ₙ', 'CₙH₂ₙ₊₂', 'CₙH₂ₙ₋₂', 'CₙHₙ'], answer: 1, explanation: 'Alkanes are saturated with single C–H bonds following CₙH₂ₙ₊₂ (methane CH₄, ethane C₂H₆…).', yearTag: '2024–2022', difficulty: 'Easy', source: 'original' },
            { q: 'Ethene decolourises bromine water because it is', options: ['Saturated', 'Unsaturated with a C=C double bond', 'An alcohol', 'Ionic'], answer: 1, explanation: 'The double bond undergoes addition with bromine, removing its orange colour — alkanes cannot do this.', yearTag: '2023–2021', difficulty: 'Medium', source: 'original' },
          ] },
      ],
    },
    biology: {
      id: 'biology', name: 'Biology', code: 'BIO',
      summary: 'Cells, living organisms, ecology, genetics and human physiology.',
      topics: [
        { id: 'bio-cells', name: 'Cell structure and organisation', minutes: 30,
          lesson: 'All living things are made of cells. Plant cells have a cell wall, chloroplasts and a large vacuole that animal cells lack. The nucleus controls cell activities; mitochondria release energy (respiration); ribosomes make proteins. Tissues → organs → organ systems → organism.',
          videoQuery: 'cell structure plant animal cells WAEC biology',
          exercises: [
            { prompt: 'Name two structures found in plant cells but not animal cells.', answer: 'Cell wall and chloroplasts (also a large permanent vacuole).' },
            { prompt: 'Which organelle releases energy for the cell?', answer: 'Mitochondrion (site of aerobic respiration).' },
          ],
          questions: [
            { q: 'Which organelle is responsible for photosynthesis in plant cells?', options: ['Mitochondrion', 'Chloroplast', 'Ribosome', 'Nucleus'], answer: 1, explanation: 'Chloroplasts contain chlorophyll, which traps light energy for photosynthesis.', yearTag: '2024–2022', difficulty: 'Easy', source: 'original' },
            { q: 'The control centre of the cell, containing genetic material, is the', options: ['Cell membrane', 'Cytoplasm', 'Nucleus', 'Vacuole'], answer: 2, explanation: 'The nucleus houses DNA and directs cell activities including division.', yearTag: '2023–2021', difficulty: 'Easy', source: 'original' },
          ] },
        { id: 'bio-ecology', name: 'Ecology and the environment', minutes: 25,
          lesson: 'An ecosystem includes living organisms plus their physical environment. Producers (green plants) make food; consumers eat other organisms; decomposers break down dead matter and recycle nutrients. Food chains show energy flow: producer → herbivore → carnivore. Pollution (e.g. oil spills, smoke) disrupts habitats and food chains.',
          videoQuery: 'ecology food chain producers consumers WAEC biology',
          exercises: [
            { prompt: 'In the chain grass → grasshopper → frog → snake, who is the producer?', answer: 'Grass (it makes its own food by photosynthesis).' },
            { prompt: 'Name the role of decomposers in an ecosystem.', answer: 'Break down dead organisms and waste, returning nutrients to the soil.' },
          ],
          questions: [
            { q: 'Organisms that make their own food through photosynthesis are called', options: ['Consumers', 'Decomposers', 'Producers', 'Herbivores'], answer: 2, explanation: 'Producers (green plants/algae) convert light energy into food at the base of the food chain.', yearTag: '2024–2022', difficulty: 'Easy', source: 'original' },
            { q: 'Which of these describes the role of decomposers?', options: ['They hunt prey', 'They photosynthesise', 'They break down dead matter and recycle nutrients', 'They pollinate flowers'], answer: 2, explanation: 'Bacteria and fungi decompose dead material, releasing minerals back into the soil.', yearTag: '2023–2021', difficulty: 'Medium', source: 'original' },
          ] },
        { id: 'bio-genetics', name: 'Genetics and variation', minutes: 30,
          lesson: 'Genes (DNA sections) control characteristics, carried on chromosomes. A genotype is the genetic makeup (e.g. Tt), phenotype is what you see (tall). Dominant traits show even with one copy (TT or Tt); recessive traits need two copies (tt). A monohybrid cross Tt × Tt gives tall:short ≈ 3:1 phenotypically.',
          videoQuery: 'genetics monohybrid cross dominant recessive WAEC biology',
          exercises: [
            { prompt: 'In a Tt × Tt cross, what fraction are homozygous tall (TT)?', answer: '1/4 (TT), 2/4 heterozygous (Tt), 1/4 recessive (tt).' },
            { prompt: 'Define phenotype vs genotype in one line each.', answer: 'Genotype = gene combination; phenotype = observable characteristic.' },
          ],
          questions: [
            { q: 'In pea plants, tallness (T) is dominant over shortness (t). A cross Tt × tt produces tall plants in the ratio', options: ['All tall', '1 tall : 1 short', '3 tall : 1 short', 'All short'], answer: 1, explanation: 'Tt gives T and t gametes; tt gives only t. Offspring: Tt (tall) and tt (short) — 1:1.', yearTag: '2024–2022', difficulty: 'Medium', source: 'original' },
            { q: 'The observable characteristic of an organism is its', options: ['Genotype', 'Phenotype', 'Karyotype', 'Genome'], answer: 1, explanation: 'Phenotype is the expressed trait; genotype is the underlying gene combination.', yearTag: '2023–2021', difficulty: 'Easy', source: 'original' },
          ] },
        { id: 'bio-human', name: 'Human physiology basics', minutes: 25,
          lesson: 'Breathing brings in oxygen and removes carbon dioxide; the alveoli in the lungs exchange gases with blood. The heart pumps blood around the body in a double circulation. Digestion breaks food down in the mouth, stomach and small intestine, where nutrients are absorbed. Kidneys filter waste as urine.',
          videoQuery: 'human body lungs heart digestion biology WAEC',
          exercises: [
            { prompt: 'Where does gas exchange happen in the lungs?', answer: 'In the alveoli (tiny air sacs surrounded by capillaries).' },
            { prompt: 'Name the organ that filters blood waste into urine.', answer: 'Kidney.' },
          ],
          questions: [
            { q: 'Gas exchange in the lungs takes place in the', options: ['Bronchi', 'Trachea', 'Alveoli', 'Diaphragm'], answer: 2, explanation: 'Alveoli have thin walls and a rich capillary supply for exchanging oxygen and carbon dioxide.', yearTag: '2024–2022', difficulty: 'Easy', source: 'original' },
            { q: 'Digested food nutrients are mainly absorbed in the', options: ['Stomach', 'Large intestine', 'Small intestine', 'Oesophagus'], answer: 2, explanation: 'The small intestine has villi that absorb nutrients into the blood.', yearTag: '2023–2021', difficulty: 'Medium', source: 'original' },
          ] },
      ],
    },
    furtherMathematics: {
      id: 'furtherMathematics', name: 'Further Mathematics', code: 'FMT',
      summary: 'Advanced algebra, calculus introductions, vectors and mechanics for engineering/computing entrants.',
      topics: [
        { id: 'fmt-vectors', name: 'Vectors and scalar products', minutes: 30,
          lesson: 'A vector has magnitude and direction (e.g. velocity). Add vectors head-to-tail. Position vectors place points relative to an origin. The scalar (dot) product a·b = |a||b|cos θ; perpendicular vectors have dot product zero. Resolve a vector into horizontal and vertical components using cos and sin.',
          videoQuery: 'vectors dot product further mathematics lesson',
          exercises: [
            { prompt: 'Resolve a 10 N force at 60° above horizontal into components.', answer: 'Horizontal 10cos60 = 5 N; vertical 10sin60 ≈ 8.66 N.' },
            { prompt: 'When are two non-zero vectors perpendicular (dot product)?', answer: 'When a·b = 0.' },
          ],
          questions: [
            { q: 'If a = (2, 3) and b = (4, −1), then a·b =', options: ['5', '8', '11', '2'], answer: 0, explanation: 'a·b = (2×4) + (3×−1) = 8 − 3 = 5.', yearTag: '2024–2022', difficulty: 'Medium', source: 'original' },
            { q: 'A force of 20 N acts at 30° to the horizontal. Its vertical component is', options: ['10 N', '17.3 N', '20 N', '34.6 N'], answer: 0, explanation: 'Vertical component = 20 sin 30° = 20 × 0.5 = 10 N.', yearTag: '2023–2021', difficulty: 'Tricky', source: 'original' },
          ] },
        { id: 'fmt-calculus', name: 'Differentiation basics', minutes: 35,
          lesson: 'The derivative measures rate of change. For y = xⁿ, dy/dx = nxⁿ⁻¹ (bring the power down, reduce it by one). Constants differentiate to zero. Second derivative gives acceleration from velocity. Turning points occur where dy/dx = 0.',
          videoQuery: 'differentiation basics further mathematics',
          exercises: [
            { prompt: 'Differentiate y = 3x⁴ − 5x + 2.', answer: 'dy/dx = 12x³ − 5.' },
            { prompt: 'Find dy/dx for y = 1/x² (write as x⁻²).', answer: '−2x⁻³.' },
          ],
          questions: [
            { q: 'If y = x³ + 2x, then dy/dx at x = 2 is', options: ['10', '12', '14', '16'], answer: 2, explanation: 'dy/dx = 3x² + 2. At x=2, dy/dx = 3(2²) + 2 = 12 + 2 = 14.', yearTag: '2024–2022', difficulty: 'Medium', source: 'original' },
            { q: 'The derivative of a constant, e.g. y = 7, is', options: ['7', '1', '0', 'x'], answer: 2, explanation: 'Constants do not change, so their rate of change is zero.', yearTag: '2023–2021', difficulty: 'Easy', source: 'original' },
          ] },
      ],
    },
  },

  faculties: [
    {
      id: 'computing-engineering', name: 'Computing & Engineering', blurb: 'Software, hardware, building things, and systems.',
      courses: [
        { id: 'software-engineering', name: 'Software Engineering', subjects: ['english', 'mathematics', 'physics', 'chemistry'], altSubjects: ['furtherMathematics'], target: 'Build and maintain software systems — you need strong maths plus the physics/chemistry base most engineering programmes require.' },
        { id: 'computer-science', name: 'Computer Science', subjects: ['english', 'mathematics', 'physics', 'chemistry'], altSubjects: ['furtherMathematics'], target: 'Computing theory, programming and systems. Maths is the gatekeeper subject.' },
        { id: 'electrical-engineering', name: 'Electrical Engineering', subjects: ['english', 'mathematics', 'physics', 'chemistry'], target: 'Circuits, power and machines — physics and maths carry the whole programme.' },
        { id: 'mechanical-engineering', name: 'Mechanical Engineering', subjects: ['english', 'mathematics', 'physics', 'chemistry'], target: 'Machines, fluids and materials — mechanics-heavy from year one.' },
        { id: 'civil-engineering', name: 'Civil Engineering', subjects: ['english', 'mathematics', 'physics', 'chemistry'], target: 'Structures, roads and water — physics first, then applied maths.' },
        { id: 'chemical-engineering', name: 'Chemical Engineering', subjects: ['english', 'mathematics', 'physics', 'chemistry'], target: 'Processes and materials at scale — chemistry leads, maths supports.' },
      ],
    },
    {
      id: 'medicine-health', name: 'Medicine & Health Sciences', blurb: 'Treating patients and understanding the human body.',
      courses: [
        { id: 'medicine-surgery', name: 'Medicine & Surgery (MBBS)', subjects: ['english', 'mathematics', 'biology', 'chemistry'], target: 'The classic science combination. Biology and chemistry depth matters most.' },
        { id: 'pharmacy', name: 'Pharmacy', subjects: ['english', 'mathematics', 'biology', 'chemistry'], target: 'Drugs and formulations — chemistry-heavy with strong biology.' },
        { id: 'nursing', name: 'Nursing', subjects: ['english', 'mathematics', 'biology', 'chemistry'], target: 'Patient care science — biology first, chemistry close behind.' },
        { id: 'medical-lab-science', name: 'Medical Laboratory Science', subjects: ['english', 'mathematics', 'biology', 'chemistry'], target: 'Diagnostics and lab science. All four core sciences feed the programme.' },
        { id: 'physiotherapy', name: 'Physiotherapy', subjects: ['english', 'mathematics', 'biology', 'chemistry'], target: 'Movement and rehabilitation — anatomy (biology) plus physics-aware mechanics.' },
      ],
    },
    {
      id: 'pure-sciences', name: 'Pure & Applied Sciences', blurb: 'Discovering how the world works.',
      courses: [
        { id: 'biochemistry', name: 'Biochemistry', subjects: ['english', 'mathematics', 'biology', 'chemistry'], target: 'Chemistry of life — both bio and chem at full depth.' },
        { id: 'microbiology', name: 'Microbiology', subjects: ['english', 'mathematics', 'biology', 'chemistry'], target: 'Microbes and immunity — biology-led with chemistry support.' },
        { id: 'physics', name: 'Physics', subjects: ['english', 'mathematics', 'physics', 'chemistry'], target: 'Fundamental laws — physics and maths are the programme.' },
        { id: 'chemistry', name: 'Chemistry', subjects: ['english', 'mathematics', 'biology', 'chemistry'], target: 'Matter and reactions — chemistry leads, maths underpins.' },
        { id: 'geology', name: 'Geology', subjects: ['english', 'mathematics', 'physics', 'chemistry'], target: 'Earth systems — physics and chemistry heavy, maths essential.' },
        { id: 'agriculture', name: 'Agriculture', subjects: ['english', 'mathematics', 'biology', 'chemistry'], target: 'Crops, soil and livestock science — biology-led, chemistry for soil/nutrition.' },
        { id: 'architecture', name: 'Architecture', subjects: ['english', 'mathematics', 'physics', 'chemistry'], altSubjects: ['furtherMathematics'], target: 'Design with engineering rigour — physics and drawing-aware maths.' },
        { id: 'data-science', name: 'Data Science', subjects: ['english', 'mathematics', 'physics', 'chemistry'], altSubjects: ['furtherMathematics'], target: 'Statistics and computation — maths first, programming close behind.' },
      ],
    },
  ],
};
