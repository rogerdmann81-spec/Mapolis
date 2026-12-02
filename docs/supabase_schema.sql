-- Mapolis Database Schema & RLS Policies
-- Designed for COPPA/FERPA compliance

-- 1. Profiles
CREATE TABLE profiles (
    player_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_uid UUID REFERENCES auth.users(id) NOT NULL UNIQUE,
    handle TEXT UNIQUE NOT NULL,
    country TEXT,
    birth_year INT,
    avatar_face TEXT DEFAULT '🧑',
    avatar_svg TEXT,
    avatar_selections JSONB,
    unlocked_avatar JSONB,
    stats JSONB DEFAULT '{"cr":0,"totalAnswered":0,"totalCorrect":0}'::jsonb,
    badges JSONB DEFAULT '[]'::jsonb,
    accessories JSONB DEFAULT '[]'::jsonb,
    link_code TEXT,
    password_hash TEXT,
    parent_email TEXT,
    is_admin BOOLEAN DEFAULT false,
    is_educator BOOLEAN DEFAULT false,
    frozen BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Classrooms
CREATE TABLE classrooms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) NOT NULL,
    name TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 3. Classroom Members
CREATE TABLE classroom_members (
    classroom_id UUID REFERENCES classrooms(id) ON DELETE CASCADE,
    profile_id UUID REFERENCES profiles(player_id) ON DELETE CASCADE,
    joined_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (classroom_id, profile_id)
);

-- 4. Sessions (Game Rounds)
CREATE TABLE sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id UUID REFERENCES profiles(player_id) ON DELETE CASCADE,
    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ NOT NULL,
    mode TEXT NOT NULL,
    tier INT,
    category TEXT,
    final_score INT DEFAULT 0,
    cards_answered INT DEFAULT 0,
    cards_correct INT DEFAULT 0
);

-- 5. Card Attempts
CREATE TABLE card_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID REFERENCES sessions(id) ON DELETE CASCADE,
    player_id UUID REFERENCES profiles(player_id) ON DELETE CASCADE,
    card_id TEXT NOT NULL,
    category TEXT,
    correct BOOLEAN NOT NULL,
    time_ms INT,
    answered_at TIMESTAMPTZ DEFAULT now()
);

-- 6. Matches (Head-to-Head)
CREATE TABLE matches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    status TEXT DEFAULT 'pending',
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 7. Match Players
CREATE TABLE match_players (
    match_id UUID REFERENCES matches(id) ON DELETE CASCADE,
    profile_id UUID REFERENCES profiles(player_id) ON DELETE CASCADE,
    PRIMARY KEY (match_id, profile_id)
);

-- 8. Match Events
CREATE TABLE match_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    match_id UUID REFERENCES matches(id) ON DELETE CASCADE,
    profile_id UUID REFERENCES profiles(player_id) ON DELETE CASCADE,
    card_id TEXT NOT NULL,
    correct BOOLEAN NOT NULL,
    score_delta INT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 9. Competitive Ratings
CREATE TABLE competitive_ratings (
    profile_id UUID PRIMARY KEY REFERENCES profiles(player_id) ON DELETE CASCADE,
    elo INT DEFAULT 1000,
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Enable RLS
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE classrooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE classroom_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE card_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE match_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE match_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE competitive_ratings ENABLE ROW LEVEL SECURITY;

-- Security Policies (RLS)

-- Profiles: Users can read their own. Admins can read all.
CREATE POLICY "Users can read own profile" ON profiles
    FOR SELECT USING (auth_uid = auth.uid());
CREATE POLICY "Admins can read all profiles" ON profiles
    FOR ALL USING (EXISTS (SELECT 1 FROM profiles WHERE auth_uid = auth.uid() AND is_admin = true));

-- Sessions: Users can read own. Educators can read their students'. Admins read all.
-- Insert is disabled directly (handled via submit_round RPC).
CREATE POLICY "Users can read own sessions" ON sessions
    FOR SELECT USING (player_id IN (SELECT player_id FROM profiles WHERE auth_uid = auth.uid()));
    
-- Card Attempts: Users can read own. Educators read their students'.
-- Insert disabled directly.
CREATE POLICY "Users can read own card attempts" ON card_attempts
    FOR SELECT USING (player_id IN (SELECT player_id FROM profiles WHERE auth_uid = auth.uid()));
CREATE POLICY "Educators can read students card attempts" ON card_attempts
    FOR SELECT USING (
        player_id IN (
            SELECT cm.profile_id FROM classroom_members cm
            JOIN classrooms c ON c.id = cm.classroom_id
            WHERE c.owner_id = auth.uid()
        )
    );

-- Matches & Events
CREATE POLICY "Players can read their matches" ON matches
    FOR SELECT USING (
        id IN (
            SELECT match_id FROM match_players mp
            JOIN profiles p ON p.player_id = mp.profile_id
            WHERE p.auth_uid = auth.uid()
        )
    );

-- Competitive Ratings: Publicly readable for leaderboards
CREATE POLICY "Competitive ratings are public" ON competitive_ratings
    FOR SELECT USING (true);

-- RPC: submit_round
CREATE OR REPLACE FUNCTION submit_round(
    session_data jsonb,
    card_attempts_data jsonb,
    star_events_data jsonb,
    progress_updates_data jsonb
) RETURNS uuid AS $$
DECLARE
    v_player_id uuid;
    v_auth_uid uuid;
    v_session_id uuid;
BEGIN
    -- Verify auth
    v_auth_uid := auth.uid();
    IF v_auth_uid IS NULL THEN
        RAISE EXCEPTION 'submit_round: not authenticated';
    END IF;
    
    v_player_id := (session_data->>'player_id')::uuid;
    
    -- Ensure player_id matches the authenticated user
    IF NOT EXISTS (SELECT 1 FROM profiles WHERE player_id = v_player_id AND auth_uid = v_auth_uid) THEN
        RAISE EXCEPTION 'submit_round: auth mismatch';
    END IF;
    
    -- Insert session
    v_session_id := (session_data->>'id')::uuid;
    INSERT INTO sessions (id, player_id, started_at, ended_at, mode, tier, category, final_score, cards_answered, cards_correct)
    VALUES (
        v_session_id,
        v_player_id,
        (session_data->>'started_at')::timestamptz,
        (session_data->>'ended_at')::timestamptz,
        session_data->>'mode',
        (session_data->>'tier')::int,
        session_data->>'category',
        (session_data->>'final_score')::int,
        (session_data->>'cards_answered')::int,
        (session_data->>'cards_correct')::int
    );
    
    -- Insert card attempts
    -- (Logic to unnest and insert jsonb array elements here)
    -- ...
    
    RETURN v_session_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;


CREATE POLICY "Users can update own profile" ON profiles
    FOR UPDATE USING (auth_uid = auth.uid());

CREATE POLICY "Users can insert own profile" ON profiles
    FOR INSERT WITH CHECK (auth_uid = auth.uid());

-- ============================================================================
-- GLOBAL ANONYMOUS GAME PLAY COUNTERS (Zero PII)
-- Tracks aggregate games played across quick_round, solo, and h2h modes.
-- ============================================================================
CREATE TABLE IF NOT EXISTS global_game_stats (
    id text PRIMARY KEY CHECK (id = 'global'),
    quick_round_games bigint NOT NULL DEFAULT 0 CHECK (quick_round_games >= 0),
    solo_games bigint NOT NULL DEFAULT 0 CHECK (solo_games >= 0),
    h2h_games bigint NOT NULL DEFAULT 0 CHECK (h2h_games >= 0),
    total_games bigint NOT NULL DEFAULT 0 CHECK (total_games >= 0),
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE global_game_stats ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE global_game_stats FROM anon, authenticated;
GRANT SELECT ON TABLE global_game_stats TO anon, authenticated;

CREATE POLICY "Public can read global game stats"
    ON global_game_stats FOR SELECT
    TO anon, authenticated
    USING (id = 'global');

CREATE OR REPLACE FUNCTION increment_global_game_count(p_mode text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_row global_game_stats%ROWTYPE;
BEGIN
    IF p_mode NOT IN ('quick_round', 'solo', 'h2h') THEN
        RAISE EXCEPTION 'invalid_game_mode: %', COALESCE(p_mode, 'null');
    END IF;

    INSERT INTO global_game_stats (id) VALUES ('global') ON CONFLICT (id) DO NOTHING;

    UPDATE global_game_stats
    SET
        quick_round_games = quick_round_games + CASE WHEN p_mode = 'quick_round' THEN 1 ELSE 0 END,
        solo_games        = solo_games        + CASE WHEN p_mode = 'solo' THEN 1 ELSE 0 END,
        h2h_games         = h2h_games         + CASE WHEN p_mode = 'h2h' THEN 1 ELSE 0 END,
        total_games       = (quick_round_games + CASE WHEN p_mode = 'quick_round' THEN 1 ELSE 0 END)
                          + (solo_games        + CASE WHEN p_mode = 'solo' THEN 1 ELSE 0 END)
                          + (h2h_games         + CASE WHEN p_mode = 'h2h' THEN 1 ELSE 0 END),
        updated_at        = now()
    WHERE id = 'global'
    RETURNING * INTO v_row;

    RETURN jsonb_build_object(
        'total_games', v_row.total_games,
        'quick_round_games', v_row.quick_round_games,
        'solo_games', v_row.solo_games,
        'h2h_games', v_row.h2h_games,
        'updated_at', v_row.updated_at
    );
END;
$$;

REVOKE ALL ON FUNCTION increment_global_game_count(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION increment_global_game_count(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION get_global_game_stats()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT jsonb_build_object(
        'total_games', total_games,
        'quick_round_games', quick_round_games,
        'solo_games', solo_games,
        'h2h_games', h2h_games,
        'updated_at', updated_at
    )
    FROM global_game_stats
    WHERE id = 'global';
$$;

REVOKE ALL ON FUNCTION get_global_game_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_global_game_stats() TO anon, authenticated;

-- ============================================================================
-- Local Profile Card Sign-In Gate RPCs
-- Checks owned profile password presence without exposing password_hash,
-- and allows legacy passwordless accounts to set an initial password once.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_owned_profile_auth_flags(p_player_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_auth_uid uuid := auth.uid();
    v_has_pw boolean;
    v_has_email boolean;
BEGIN
    IF v_auth_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    SELECT (password_hash IS NOT NULL), (parent_email IS NOT NULL)
    INTO v_has_pw, v_has_email
    FROM public.profiles
    WHERE player_id = p_player_id
      AND auth_uid = v_auth_uid;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'owned', false,
            'has_password', true,
            'has_email', false
        );
    END IF;

    RETURN jsonb_build_object(
        'owned', true,
        'has_password', COALESCE(v_has_pw, false),
        'has_email', COALESCE(v_has_email, false)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_owned_profile_auth_flags(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_owned_profile_auth_flags(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_initial_password(p_player_id uuid, p_password_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_auth_uid uuid := auth.uid();
    v_updated uuid;
BEGIN
    IF v_auth_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    IF p_password_hash IS NULL OR length(trim(p_password_hash)) < 16 THEN
        RAISE EXCEPTION 'Invalid password hash';
    END IF;

    UPDATE public.profiles
    SET password_hash = p_password_hash,
        recovery_created_at = COALESCE(recovery_created_at, now()),
        updated_at = now()
    WHERE player_id = p_player_id
      AND auth_uid = v_auth_uid
      AND password_hash IS NULL
    RETURNING player_id INTO v_updated;

    IF v_updated IS NULL THEN
        RAISE EXCEPTION 'Cannot set initial password';
    END IF;

    RETURN jsonb_build_object(
        'ok', true,
        'player_id', v_updated
    );
END;
$$;

REVOKE ALL ON FUNCTION public.set_initial_password(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_initial_password(uuid, text) TO authenticated;
