# SkillTreeFarm

*There is always something new to learn, and always something new to grow.* 🌱

[![Launch SkillTreeFarm](https://img.shields.io/badge/Launch-SkillTreeFarm-568B46?style=for-the-badge&logo=github&logoColor=white)](https://kbalbelda-mlai.github.io/SkillTreeFarm/)

## Overview

SkillTreeFarm is an interactive learning management and portfolio visualization system that transforms personal learning achievements into a vibrant, evolving agricultural landscape.

Inspired by the atmosphere of cozy simulation games, the project reimagines traditional course catalogues, learning roadmaps, and collections of certificates as a living representation of knowledge. Each plant represents a learning activity, while its growth reflects the learner's progress, accomplishments, and practical application
of knowledge.

Originally developed to organize and showcase my DataCamp learning journey, SkillTreeFarm combines structured skill development, gamification, and interactive data visualization to make continuous
learning more engaging, meaningful, and rewarding.

Rather than simply collecting certificates, the project encourages learners to cultivate knowledge and turn it into something tangible.

## Highlights and Features

- **Interactive Knowledge Landscape:** Visualizes learning achievements as a growing agricultural landscape.
- **Structured Skill Trees:** Organizes courses into interconnected, prerequisite-based learning pathways.
- **Gamified Progression:** Rewards learning milestones through plant growth, unlockable courses, and collectible badges.
- **Evidence-Based Learning:** Connects course certificates with practical projects and demonstrated competencies.
- **Dynamic Environment:** Features custom botanical artwork, modular animations, and ambient wildlife.
- **Live Portfolio:** Automatically reflects recorded learning achievements in a publicly accessible landscape.
- **Secure Learning Management:** Separates public visualization from authenticated personal progress management.
- **Reproducible Application:** Supports independent deployment and customization of learning catalogues and graphical assets.

## Operation

SkillTreeFarm operates through two interconnected modes designed 
for personal learning management and public portfolio visualization.

### Biome Mode 🌏

![Biome Mode](docs/Biome_Mode.gif)

Biome Mode serves as the publicly accessible representation of 
the learner's knowledge and achievements. Each plot represents a knowledge domain, while each individual 
plant represents a course or learning activity.

Visitors can navigate the landscape, search for specific plots, 
discover learning achievements, and access publicly shared 
certificates and project evidence.

### Tree Mode 🌲

![Tree Mode](docs/Tree_Mode.gif)

Tree Mode serves as the private learning management workspace  accessible exclusively to the authenticated owner.

Courses are organized into interconnected skill trees, where  prerequisites determine the availability of succeeding courses. 
Available courses are visually highlighted to guide the learner  toward their next learning opportunity.

The owner can record course progression, add certificates of  completion, and submit evidence of practical application. Recorded achievements are automatically reflected in Biome Mode.

### Learning Progression

Each learning activity is represented through different visual states:

| State | Requirement |
| --- | --- |
| Empty Plot Slot | Course not started |
| Sapling | Course started |
| Mature Plant | Certificate of completion recorded |
| Bountiful Harvest | Certificate and at least one project evidence recorded |

## Architecture

### System Architecture

Both Biome Mode and Tree Mode operate from a shared relational database, ensuring consistency between learning records, skill tree progression, and botanical growth.

```mermaid
flowchart TD
    A[SkillTreeFarm] --> B[Biome Mode]
    A --> C[Tree Mode]
    B --> D[Public Read-Only Access]
    C --> E[Authenticated Owner Access]
    D --> F[Supabase Backend]
    E --> F
    F --> G[(PostgreSQL Database)]
    H[Modular Graphical Assets] --> B
    H --> C
```

The current implementation consists of:

- 744 individual learning activities and permanent planting slots.
- 40 knowledge domains represented by distinct botanical varieties.
- 15 interconnected skill trees.
- 1,266 prerequisite relationships.
- 389 individual botanical and environmental graphical components.
- 41 technology badge illustrations.

### Technical Stack

**Frontend**

![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=for-the-badge&logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS-1572B6?style=for-the-badge&logo=css&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)

**Graphics and Visualization**

![Canvas](https://img.shields.io/badge/HTML_Canvas-34495E?style=for-the-badge&logo=html5&logoColor=white)
![SVG](https://img.shields.io/badge/SVG-FFB13B?style=for-the-badge&logo=svg&logoColor=black)

**Backend and Database**

![Supabase](https://img.shields.io/badge/Supabase-3FCF8E?style=for-the-badge&logo=supabase&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)

**Development and Deployment**

![Python](https://img.shields.io/badge/Python-3776AB?style=for-the-badge&logo=python&logoColor=white)
![GitHub](https://img.shields.io/badge/GitHub-181717?style=for-the-badge&logo=github&logoColor=white)
![GitHub Pages](https://img.shields.io/badge/GitHub_Pages-222222?style=for-the-badge&logo=github&logoColor=white)


### Techniques and Methodologies

- **Data Engineering:** Relational data modelling, database normalization, and data integrity.
- **Graph Theory:** Directed acyclic graphs, dependency mapping, and prerequisite-based progression.
- **Computer Graphics:** Sprite compositing, coordinate transformations, depth sorting, and procedural animation.
- **Data Visualization and UI/UX:** Interactive spatial visualization, gamification, and visual feedback.
- **Software Engineering:** Modular architecture, API integration, authentication, and row-level security.
- **Generative AI:** AI-assisted asset creation and software development.

## Installation

SkillTreeFarm can be independently deployed as a standalone web application using Supabase as its backend. No frontend build process or additional JavaScript packages are required.

### 1. Obtain the Project Files

Download this repository using GitHub's **Code > Download ZIP**
option and extract its contents into a local directory.

Preserve the original directory structure.

### 2. Configure the Database

1. Create an account at [Supabase](https://supabase.com/).
2. Create a new project using the PostgreSQL database.
3. Enable the Data API.
4. Open the SQL Editor in the Supabase dashboard.
5. Execute the SQL scripts provided in the `database/` directory
   in the following sequence:

| Script | Purpose |
| --- | --- |
| `01_schema.sql` | Creates database tables, relationships, constraints, security policies, and backend functions. |
| `02_seed.sql` | Populates the initial learning catalogue, prerequisites, skill tree layouts, and planting slots. |
| `03_register_owner.sql` | Registers the authorized application owner. |
| `04_public_biome_access.sql` | Enables controlled public access to Biome Mode. |

Run these scripts only against a new database.

Before executing `03_register_owner.sql`:

1. Navigate to Authentication > Users in Supabase.
2. Create a user with an email address and password.
3. Copy the generated user UUID.
4. Replace `REPLACE_WITH_YOUR_AUTH_USER_UUID` in a local
   copy of the SQL script.
5. Execute the modified script.

Disable unnecessary public user registration, as the application is designed for a single authorized owner.

### 3. Connect the Application

Retrieve the Project URL and Publishable Key from the Supabase dashboard.

Open `config/public-config.js` and enter the following information:

```javascript
window.STF_PUBLIC_CONFIG = Object.freeze({
  projectUrl: "YOUR_SUPABASE_PROJECT_URL",
  publishableKey: "YOUR_SUPABASE_PUBLISHABLE_KEY"
});
```

Alternatively, leave the configuration empty and enter the connection details through the application's Connect interface.


### 4. Run or Deploy the Application

**Local Installation**

If Python is installed, open a terminal in the project root directory and execute:

```bash
python -m http.server 8000 --bind 127.0.0.1
```

Open `http://localhost:8000` in a web browser.

**Online Deployment**

The application can also be hosted using GitHub Pages:

1. Upload the project files to your own GitHub repository.
2. Navigate to Settings > Pages.
3. Select Deploy from a branch.
4. Select the `main` branch and `/ (root)` directory.
5. Save the configuration and wait for deployment.

Once deployed, Biome Mode is accessible to public visitors, while Tree Mode requires authentication by the registered owner.

### 5. Customize the Learning Catalogue

The provided database seed contains a sample learning catalogue rather than the original DataCamp course catalogue.

Individual learning activities can be customized through the Supabase SQL Editor. For example:

```sql
UPDATE public.courses
SET course_name = 'Your Course Name',
    description = 'Your Course Description'
WHERE course_id = 'DC-0001';
```

Personal learning progress, certificates, and project evidence can subsequently be recorded through Tree Mode.

## Acknowledgements and Licensing

### Acknowledgements

SkillTreeFarm was developed as an independent personal project inspired by the visual atmosphere and charm of cozy simulation games, particularly Animal Crossing, Harvest Moon, and Stardew Valley. The project was originally conceived as a creative approach to organizing and showcasing my personal DataCamp learning journey.

Generative AI was used to assist with graphical asset creation, software development, and iterative design refinement, guided by human creative direction and project requirements.

SkillTreeFarm is not affiliated with, sponsored by, or endorsed by DataCamp, the aforementioned videogame developers, or any third-party technology providers.

### Licensing

- **Software and Source Code:** [MIT License](LICENSE)
- **Original Graphical Assets:** [Creative Commons Attribution 4.0 International](LICENSE-ASSETS.md)
- **Nunito Typeface:** [SIL Open Font License 1.1](assets/fonts/OFL.txt)

Third-party technology names, logos, and trademarks remain the property of their respective owners and are excluded from the project's license grants.

The publicly distributed database contains a sample learning catalogue and does not include the original DataCamp course catalogue or the author's personal learning records.
