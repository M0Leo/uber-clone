"use client"

import { Logo } from "@/components/brand/logo"
import { LogoutButton } from "./logout-button"
import { ThemeToggle } from "./theme-toggle"
import Link from "next/link"

export function AppHeader() {

  return (
    <header className="sticky top-0 z-20 border-b border-border/70 bg-background/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-5 sm:px-8">
          <Logo />
        <div className="flex items-center gap-6 text-sm font-medium text-muted-foreground">
          <Link href="/">
            Home
          </Link>
          <Link href="/profile">
            Profile
          </Link>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <LogoutButton />
        </div>
      </div>
    </header>
  )
}
