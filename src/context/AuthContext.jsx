import React, { createContext, useContext, useState, useEffect } from 'react';
import API_BASE from '../config';

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
    const [admin, setAdmin] = useState(null);
    const [loading, setLoading] = useState(true);

    const verifySession = async () => {
        try {
            const response = await fetch(`${API_BASE}/api/auth/verify`, { 
                method: 'GET',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
            });

            if (response.ok) {
                const data = await response.json();
                setAdmin(data);
            } else {
                setAdmin(null);
            }
        } catch (error) {
            console.error('Session verification failed:', error);
            setAdmin(null);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        verifySession();
    }, []);

    const login = async (username, password) => {
        const response = await fetch(`${API_BASE}/api/auth/login`, { 
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password }),
            credentials: 'include',
        });

        const data = await response.json();

        if (response.ok) {
            setAdmin(data.admin);
            return { success: true };
        } else {
            return { success: false, message: data.message || 'Login failed' };
        }
    };

    const logout = async () => {
        try {
            await fetch(`${API_BASE}/api/auth/logout`, { 
                method: 'POST',
                credentials: 'include',
            });
            setAdmin(null);
        } catch (error) {
            console.error('Logout failed:', error);
        }
    };

    return (
        <AuthContext.Provider value={{ admin, loading, login, logout, verifySession }}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
};



