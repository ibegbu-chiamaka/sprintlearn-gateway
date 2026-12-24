import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { ArrowRight, BadgeCheck, BookOpen, Loader2, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

export const FALLBACK_THUMBNAIL =
  "https://images.unsplash.com/photo-1633356122544-f134324a6cee?w=800&h=450&fit=crop";

/** Swap a broken course thumbnail for the fallback image (once). */
export function handleThumbnailError(event: React.SyntheticEvent<HTMLImageElement>) {
  const img = event.currentTarget;
  if (img.src !== FALLBACK_THUMBNAIL) img.src = FALLBACK_THUMBNAIL;
}

interface FeaturedCourse {
  id: string;
  title: string;
  description: string | null;
  thumbnail_url: string | null;
  price: number | null;
  is_practical: boolean | null;
  category: string | null;
  instructor: { full_name: string | null; is_verified_expert: boolean | null } | null;
}

export function FeaturedCourses() {
  const { data: courses, isLoading, isError } = useQuery({
    queryKey: ["featured-courses"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("courses")
        .select(`id, title, description, thumbnail_url, price, is_practical, category, instructor:profiles!courses_instructor_id_fkey(full_name, is_verified_expert)`)
        .eq("is_published", true)
        .order("created_at", { ascending: false })
        .limit(3);
      if (error) throw error;
      return (data || []) as unknown as FeaturedCourse[];
    },
  });

  return (
    <section className="py-20 bg-background">
      <div className="container px-4">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-10">
          <div>
            <h2 className="text-3xl md:text-4xl font-bold text-foreground mb-3">
              Featured <span className="text-sprint">Courses</span>
            </h2>
            <p className="text-lg text-muted-foreground max-w-xl">
              Start learning today with courses from our expert instructors.
            </p>
          </div>
          <Link to="/courses">
            <Button variant="outline">
              View all courses <ArrowRight className="w-4 h-4" />
            </Button>
          </Link>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-8 h-8 animate-spin text-sprint" />
          </div>
        ) : isError || !courses || courses.length === 0 ? (
          <div className="text-center py-16 bg-muted rounded-xl">
            <BookOpen className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
            <p className="text-muted-foreground">
              {isError
                ? "Courses couldn't load right now. Please try again in a moment."
                : "New courses are on the way — check back soon."}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {courses.map((course, i) => {
              const isPaid = !!course.price && course.price > 0;
              return (
                <motion.div
                  key={course.id}
                  className="bg-card border border-border rounded-xl overflow-hidden card-hover group"
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.05 }}
                  whileHover={{ y: -4 }}
                >
                  <Link to={`/courses/${course.id}`} className="block relative aspect-video" aria-label={`View ${course.title}`}>
                    <img
                      src={course.thumbnail_url || FALLBACK_THUMBNAIL}
                      alt={course.title}
                      className="w-full h-full object-cover"
                      loading="lazy"
                      onError={handleThumbnailError}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
                    <div className="absolute top-3 left-3 flex items-center gap-1.5">
                      {course.is_practical && (
                        <span className="px-2 py-1 rounded-full bg-sprint text-sprint-foreground text-xs font-medium">Practical</span>
                      )}
                      {course.category && course.category !== "general" && (
                        <span className="px-2 py-1 rounded-full bg-primary/80 text-primary-foreground text-xs font-medium capitalize">{course.category}</span>
                      )}
                    </div>
                  </Link>
                  <div className="p-4 space-y-3">
                    <div>
                      <Link to={`/courses/${course.id}`}>
                        <h3 className="font-semibold text-card-foreground line-clamp-1 group-hover:text-sprint transition-colors">{course.title}</h3>
                      </Link>
                      <p className="text-sm text-muted-foreground mt-1 line-clamp-2">
                        {course.description || "No description available"}
                      </p>
                    </div>
                    <p className="text-xs text-muted-foreground flex items-center gap-1">
                      <Users className="w-3 h-3" /> by {course.instructor?.full_name || "Instructor"}
                      {course.instructor?.is_verified_expert && (
                        <span className="inline-flex items-center gap-0.5 text-sprint" title="Verified expert">
                          <BadgeCheck className="w-3.5 h-3.5" /> Verified
                        </span>
                      )}
                    </p>
                    <div className="flex items-center justify-between pt-2 border-t border-border">
                      <span className="text-lg font-bold text-foreground">
                        {!isPaid ? <span className="text-success">Free</span> : `$${course.price}`}
                      </span>
                      <Link to={`/courses/${course.id}`}>
                        <Button size="sm" variant="sprint">View course</Button>
                      </Link>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
